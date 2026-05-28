// Fault Locator Engine Logic for 66kV OHTL Ring Network using Excel APP sequences
import { APP_SEQUENCES } from './mockData.js';

export const locateFault = ({ lineId, pov, distance, appSequences }) => {
  const activeSequences = appSequences || APP_SEQUENCES;
  let segments = [];
  let transitCount = 0;
  let transitLineName = "";

  // 1. Check for compound loop paths:
  if (lineId === 'Line 1' && pov === 'APC') {
    // Path: APC -> Line 3 -> APRCO -> Line 1
    // Uses the "APC to GTPP (Line 2 - APC Backup)" sequence which goes APC -> APRCO -> GTPP.
    const backupSeq = activeSequences["APC to GTPP (Line 2 - APC Backup)"];
    if (backupSeq) {
      segments = backupSeq.segments;
      // The transit line is Line 3 (APC to APRCO). In this sequence, segments up to APRCO are the transit.
      const aprcoIdx = segments.findIndex(seg => seg.to === 'APRCO' || seg.from === 'APRCO');
      transitCount = aprcoIdx !== -1 ? aprcoIdx + 1 : 0;
      transitLineName = "Line 3 (Interconnection)";
    }
  } else if (lineId === 'Line 2' && pov === 'APRCO') {
    // Path: APRCO -> Line 3 -> APC -> Line 2
    // Uses the "APRCO to APC (Line 3 - APRCO POV)" sequence which goes APRCO -> APC -> GTPP.
    const mainSeq = activeSequences["APRCO to APC (Line 3 - APRCO POV)"];
    if (mainSeq) {
      segments = mainSeq.segments;
      // The transit line is Line 3 (APRCO to APC). In this sequence, segments up to APC are the transit.
      const apcIdx = segments.findIndex(seg => seg.to === 'APC' || seg.from === 'APC');
      transitCount = apcIdx !== -1 ? apcIdx + 1 : 0;
      transitLineName = "Line 3 (Interconnection)";
    }
  } else if (lineId === 'Line 3' && pov === 'APC') {
    // Direct path for Line 3 from APC POV.
    // Uses the "APC to GTPP (Line 2 - APC Backup)" sequence. Line 3 is the first part of this sequence (APC to APRCO).
    const backupSeq = activeSequences["APC to GTPP (Line 2 - APC Backup)"];
    if (backupSeq) {
      segments = backupSeq.segments;
      transitCount = 0;
      transitLineName = "";
    }
  } else if (lineId === 'Line 3' && pov === 'MidElec') {
    // For Line 3, MidElec has a single relay option in the UI. Under the hood, we check both loop paths:
    // Path 1 (via Line 1): GTPP -> Line 1 -> APRCO -> Line 3
    // Path 2 (via Line 2): GTPP -> Line 2 -> APC -> Line 3 (reversed)
    const line1Seq = activeSequences["GTPP to APRCO (Line 1 - GTPP POV)"];
    const line2Seq = activeSequences["GTPP to APC (Line 2 - GTPP POV)"];
    const line3Seq = activeSequences["APRCO to APC (Line 3 - APRCO POV)"];
    
    if (line1Seq && line3Seq && line2Seq) {
      // Build Path 1: GTPP -> Line 1 -> APRCO -> Line 3
      const path1Segments = [...line1Seq.segments, ...line3Seq.segments];
      const path1TransitCount = line1Seq.segments.length;
      const path1TransitLen = line1Seq.segments.reduce((acc, s) => acc + (s.length || 0), 0);
      const path1TotalLen = path1Segments.reduce((acc, s) => acc + (s.length || 0), 0);

      // Build Path 2: GTPP -> Line 2 -> APC -> Line 3 (reversed)
      const line3Reversed = [...line3Seq.segments].reverse().map(seg => ({
        ...seg,
        from: seg.to,
        to: seg.from,
        fromCoords: seg.toCoords,
        toCoords: seg.fromCoords
      }));
      const path2Segments = [...line2Seq.segments, ...line3Reversed];
      const path2TransitCount = line2Seq.segments.length;
      const path2TransitLen = line2Seq.segments.reduce((acc, s) => acc + (s.length || 0), 0);
      const path2TotalLen = path2Segments.reduce((acc, s) => acc + (s.length || 0), 0);

      if (distance > path1TransitLen && distance <= path1TotalLen) {
        segments = path1Segments;
        transitCount = path1TransitCount;
        transitLineName = "Line 1 (MidElec - APRCO)";
      } else if (distance > path2TransitLen && distance <= path2TotalLen) {
        segments = path2Segments;
        transitCount = path2TransitCount;
        transitLineName = "Line 2 (MidElec - APC)";
      } else {
        // Fallback: default to Path 1
        segments = path1Segments;
        transitCount = path1TransitCount;
        transitLineName = "Line 1 (MidElec - APRCO)";
      }
    }
  }

  // 2. Fallback to direct paths if compound path was not matched:
  if (!segments.length) {
    let searchPov = pov;
    if (pov === 'MidElec') {
      searchPov = 'GTPP';
    }

    const sequenceKey = Object.keys(activeSequences).find(key => {
      const seq = activeSequences[key];
      return seq.lineId === lineId && seq.pov === searchPov;
    });

    if (sequenceKey) {
      segments = activeSequences[sequenceKey].segments;
    }
  }

  if (!segments || !segments.length) {
    return {
      success: false,
      error: `No predefined relay sequence found for ${lineId} from POV ${pov}.`
    };
  }

  let accumulatedDistance = 0;
  let targetSegment = null;
  let relativeOffset = 0;
  let targetIdx = -1;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const len = seg.length || 0;
    if (distance >= accumulatedDistance && distance <= accumulatedDistance + len) {
      targetSegment = seg;
      relativeOffset = distance - accumulatedDistance;
      targetIdx = i;
      break;
    }
    accumulatedDistance += len;
  }

  if (!targetSegment) {
    return {
      success: false,
      error: `Distance ${distance}m exceeds total loop sequence length of ${Math.round(accumulatedDistance)}m.`,
      totalLength: accumulatedDistance
    };
  }

  const ratio = targetSegment.length > 0 ? (relativeOffset / targetSegment.length) : 0;
  const faultLat = targetSegment.fromCoords.lat + (targetSegment.toCoords.lat - targetSegment.fromCoords.lat) * ratio;
  const faultLng = targetSegment.fromCoords.lng + (targetSegment.toCoords.lng - targetSegment.fromCoords.lng) * ratio;

  // Compile description highlighting if the fault sits on the loop transit line or the target line:
  let desc = "";
  const isCable = targetSegment.type === 'cable';
  const elementStr = isCable 
    ? `cable segment: "${targetSegment.name}"` 
    : `overhead span: "${targetSegment.name}" (between ${targetSegment.from} and ${targetSegment.to})`;

  if (transitCount > 0 && targetIdx < transitCount) {
    desc = `[Ring Loop Alert] Fault is located on the loop transit line: ${transitLineName} before reaching target line ${lineId}. Pinpointed inside ${elementStr}, approximately ${Math.round(relativeOffset)} meters past ${targetSegment.from}.`;
  } else {
    desc = `Fault pinpointed along target line ${lineId} (inside ${elementStr}). Approximately ${Math.round(relativeOffset)} meters past ${targetSegment.from} (${Math.round(distance)}m from POV relay).`;
  }

  return {
    success: true,
    segmentType: targetSegment.type || 'span',
    segmentId: targetSegment.id || `S_${targetSegment.from}_${targetSegment.to}`,
    segmentName: targetSegment.name,
    from: targetSegment.from,
    to: targetSegment.to,
    relativeOffset: Math.round(relativeOffset),
    totalLineLength: Math.round(accumulatedDistance),
    faultCoords: { lat: faultLat, lng: faultLng },
    description: desc
  };
};

