# 66kV OHTL Ring Network Inspection System: Architecture Specification

This document details the systems architecture, database schemas, algorithmic logic, and mobile UI frameworks for the **66kV Overhead Transmission Line (OHTL) Ring Network Inspection System** designed for **MidElec**.

---

## 1. System Context & Network Topology

The MidElec OHTL infrastructure consists of a closed-loop ring network designed to provide redundant power supply corridors to clients **APRCO** and **APC**.

```mermaid
graph TD
    classDef substation fill:#111827,stroke:#00f2fe,stroke-width:2px,color:#fff;
    classDef cable fill:none,stroke:#8c7ae6,stroke-width:3px,stroke-dasharray: 5 5;
    classDef overhead fill:none,stroke:#00f2fe,stroke-width:2px;

    MidElec["MidElec Power Source<br/>(Generation Source)"]:::substation
    APRCO["APRCO Substation<br/>(Client A)"]:::substation
    APC["APC Substation<br/>(Client B)"]:::substation

    %% Line 1 Connections
    MidElec -- "Line 1 Start Cable (450m)" --> T1["Tower 1 (Dead-end)"]
    T1 -- "Overhead Spans (T1-T18)" --> T18["Tower 18 (Dead-end)"]
    T18 -- "Line 1 End Cable (320m)" --> APRCO

    %% Line 2 Connections
    MidElec -- "Line 2 Start Cable (500m)" --> T19["Tower 19 (Dead-end)"]
    T19 -- "Overhead Spans (T19-T37)" --> T37["Tower 37 (Dead-end)"]
    T37 -- "Line 2 End Cable (410m)" --> APC

    %% Line 3 Connections
    APRCO -- "Line 3 Start Cable (380m)" --> T38["Tower 38 (Dead-end)"]
    T38 -- "Overhead Spans (T38-T56)" --> T56["Tower 56 (Dead-end)"]
    T56 -- "Line 3 End Cable (550m)" --> APC

    linkStyle 0,2,3,5,6,8 stroke:#8c7ae6,stroke-width:3px,stroke-dasharray: 5 5;
    linkStyle 1,4,7 stroke:#00f2fe,stroke-width:2.5px;
```

### Physical Topology Specifications
- **Total Physical Towers:** Exactly 56 towers.
- **Segment Divisions:**
  - **Line 1 (Midelec 1):** Directly feeds APRCO. Towers 1 to 18 (18 towers). Contains 17 overhead spans.
  - **Line 2 (Midelec 2):** Directly feeds APC. Towers 19 to 37 (19 towers). Contains 18 overhead spans.
  - **Line 3 (Midelec 3 / Interconnection):** Links APRCO to APC. Towers 38 to 56 (19 towers). Contains 18 overhead spans.
- **Termination Cables:** Six underground (UG) XLPE insulated copper cables link substations to dead-end entry towers.

---

## 2. Core Functional Modules & Algorithmic Logic

### Module 1: Fault Locator Engine
The engine converts linear fault distances ($D_f$) reported by distance protection relays (at substation ends) into exact coordinates and span identifiers.

#### 1. Directional Routing Matrix
Distance measurements originate from specific substation protection relays. The engine builds an ordered sequence of line segments based on the selected Point of View (POV):

| POV Substation | Target Line | Directional Sequence of Segments |
| :--- | :--- | :--- |
| **MidElec** | Line 1 | Start Cable $\rightarrow$ Towers 1 to 18 (Spans 1 to 17) $\rightarrow$ End Cable |
| **APRCO** | Line 1 | End Cable $\rightarrow$ Towers 18 to 1 (Spans 17 to 1) $\rightarrow$ Start Cable |
| **MidElec** | Line 2 | Start Cable $\rightarrow$ Towers 19 to 37 (Spans 18 to 35) $\rightarrow$ End Cable |
| **APC** | Line 2 | End Cable $\rightarrow$ Towers 37 to 19 (Spans 35 to 18) $\rightarrow$ Start Cable |
| **APRCO** | Line 3 | Start Cable $\rightarrow$ Towers 38 to 56 (Spans 36 to 53) $\rightarrow$ End Cable |
| **APC** | Line 3 | End Cable $\rightarrow$ Towers 56 to 38 (Spans 53 to 36) $\rightarrow$ Start Cable |

#### 2. Locating Algorithm Pseudocode
```typescript
interface Segment {
  id: string;
  name: string;
  type: 'cable' | 'span';
  length: number;
  from: string;
  to: string;
  fromCoords: { lat: number; lng: number };
  toCoords: { lat: number; lng: number };
}

function locateFault(lineId: string, pov: string, D_f: number, db: Database): FaultResult {
  // 1. Fetch line parameters and build the sequence according to direction table
  const segments: Segment[] = buildDirectionalSegments(lineId, pov, db);
  
  let accumulatedDistance = 0;
  let targetSegment: Segment | null = null;
  let relativeOffset = 0;

  // 2. Loop and compare cumulative distance
  for (const seg of segments) {
    if (D_f >= accumulatedDistance && D_f <= (accumulatedDistance + seg.length)) {
      targetSegment = seg;
      relativeOffset = D_f - accumulatedDistance;
      break;
    }
    accumulatedDistance += seg.length;
  }

  if (!targetSegment) {
    return { success: false, error: "Fault distance exceeds line length." };
  }

  // 3. Interpolate GPS Coordinates
  const ratio = relativeOffset / targetSegment.length;
  const faultLat = targetSegment.fromCoords.lat + (targetSegment.toCoords.lat - targetSegment.fromCoords.lat) * ratio;
  const faultLng = targetSegment.fromCoords.lng + (targetSegment.toCoords.lng - targetSegment.fromCoords.lng) * ratio;

  return {
    success: true,
    segmentType: targetSegment.type,
    segmentId: targetSegment.id,
    relativeOffset: relativeOffset,
    coords: { lat: faultLat, lng: faultLng },
    description: `Fault inside ${targetSegment.type} "${targetSegment.name}". ${Math.round(relativeOffset)}m past ${targetSegment.from}`
  };
}
```

---

### Module 2: GPS Tracking, Dynamic Geofencing & Audio Alerts
Provides driving/patrol inspectors with hands-free safety and inspection status warnings.

```
       [Car (v = 80 km/h)] 
               |
               v   (Bearing: 45°)
      +-----------------+
      |                 |
      |   Geofence      | ----> scales dynamically up to 300 meters
      |   Bubble        |
      |                 |
      |     (Tower 14)  |
      +-----------------+
               |
               +----> Audio Trigger: "Approaching Tower 14 in 240 meters, suspension type."
```

#### 1. Dynamic Geofence Radius Calculation
To prevent missing towers when driving at high speed and reduce warning noise when driving slowly, the warning radius ($R_{geo}$) scales dynamically based on speed ($v$) in km/h:

$$R_{geo}(v) = R_{\min} + (R_{\max} - R_{\min}) \cdot \left(\frac{\max(v_{\min}, \min(v_{\max}, v)) - v_{\min}}{v_{\max} - v_{\min}}\right)$$

*Parameters Used:*
* $R_{\min} = 50\text{ meters}$ (Covers slow walking/crawling inspections)
* $R_{\max} = 300\text{ meters}$ (Allows sufficient response time at cruising speeds)
* $v_{\min} = 20\text{ km/h}$, $v_{\max} = 80\text{ km/h}$

#### 2. Vector Direction Verification
To avoid alerting for towers on adjacent lines, the app filters towers using a bearing check.
* **Vehicle Heading Vector ($\theta_{car}$):** Derived from sequential GPS coordinates.
* **Vector to Target Tower ($\theta_{target}$):**
  $$\theta_{target} = \text{atan2}(\sin(\Delta \lambda)\cos(\phi_2), \cos(\phi_1)\sin(\phi_2) - \sin(\phi_1)\cos(\phi_2)\cos(\Delta \lambda))$$
* **Angle Delta Check:** Alert triggers ONLY if the absolute delta is within the driving path cone:
  $$|\theta_{car} - \theta_{target}| \le 45^\circ$$

---

### Module 3: Historical Fault Hotspots & Heatmaps
Translates historical fault database records (`fault_logs`) into geographic density heatmaps to prioritize maintenance (insulator cleaning in dust zones, vibration dampening in gusty spans).

* **Database Layer:** Store records containing coordinates, timestamps, and environmental tags (`dust`, `salt`, `birds`).
* **Heatmap Aggregation:** Spatial points are aggregated using **Kernel Density Estimation (KDE)** to render colored circular bounds.
* **Dynamic Overlays:** Map tiles render red/orange overlays over high-frequency regions (e.g., Bird corridors near Tower 8-15).

---

### Module 4: Local-First Data Management & Offline Sync
Ensures field technicians can read/write data in remote desert areas lacking cellular network coverage.

* **SQLite Cache:** Relational tables and active edits are cached in the local SQLite file.
* **Conflict-Free Synchronization:**
  - **Client Action Logs:** Inserts and Updates append to a local queue with incremental version stamps and local UUIDs.
  - **Sync Trigger:** When a connection is re-established, the app issues a `POST /api/v1/sync` payload.
  - **Resolution Protocol (Last-Write-Wins with Client-Merge):** Conflict resolution is performed based on the `last_modified` timestamp. If field engineers edit the same tower details, the system flags a warning modal showing both inputs.

---

## 3. UI/UX Component & Wireframe Blueprint

The layout follows an ergonomic, high-contrast, bottom-navigation design tailored for one-handed thumb navigation.

```
+--------------------------------------------------+
| [⚡] MidElec OHTL Ring System      [Offline Mode] |  <-- Status Bar (Battery-friendly dark mode)
+--------------------------------------------------+
|                                                  |
|                   MAIN VIEWPORT                  |
|                                                  |
|  - Renders Active Tab                            |
|  - Renders Leaflet GIS map with dark tiles       |
|  - Telemetry and HUD cards                       |
|                                                  |
|                                                  |
+--------------------------------------------------+
|   [📊]      [⚡]      [🧭]      [🔥]      [💾]   |  <-- Bottom Navigation (Sticky to thumb)
|  Status   FaultLoc  Inspect   Hotspots  Database |
+--------------------------------------------------+
```

### Core Navigation Screen Structures

#### Screen 1: Status Dashboard
* **Primary Element:** Ring network integrity meter (health percentage).
* **Secondary Element:** Large stat callouts displaying active towers, total path length, and active warning alerts.
* **Aesthetic:** Dark base theme (`#080c14`), glass card structures, and a glowing neon-green health gauge.

#### Screen 2: Fault Locator Tool
* **Input Widgets:** Dropdowns for POV Protection relays and numeric text field for relay distance ($D_f$).
* **Action Button:** Sticky, large blue button to run calculations.
* **Result Panel:** Linear route visualization showing exact towers and offset, and a map showing the fault pin.

#### Screen 3: Live Driving HUD (Inspect)
* **Speedometer Dial:** Large circular gauge with speedometer.
* **Interactive Elements:** Speed adjuster slider (simulates real driving ticks).
* **Speech Synthesis Controller:** Toggle button to mute/unmute TTS announcements.
* **Recent Warnings List:** Scrollable list of upcoming structures within the dynamic geofence radius.

#### Screen 4: Database Edit Registry
* **Registry Sub-Selector:** Small horizontal pill tabs to toggle active tables: `Towers`, `Spans`, `Cables`, `Logs`.
* **Excel Workbook Uploader:** Drag-and-drop file target. Allows rapid spreadsheet mapping.
* **Grid Sheet:** Responsive tables with inline edit buttons, row-level deletions, and coordinate validator flags.

---

## 4. Technology Stack Recommendations

| Layer | Preferred Technology | Rationale |
| :--- | :--- | :--- |
| **Mobile Core Framework** | **Flutter (Dart)** | - High-performance custom graphics (Skia/Impeller) for map rendering.<br/>- Single codebase compile to iOS/Android with native speed.<br/>- Highly consistent rendering on diverse rugged field tablets. |
| **Local Database Engine** | **SQLite + SpatiaLite** | - Native spatial querying support (`ST_Distance`, `ST_Within`).<br/>- Extremely fast read/write speeds, Zero-configuration, zero server overhead on-device. |
| **Map Renderer SDK** | **Mapbox Maps SDK** | - Robust offline vector tile caching (allows zooming/panning maps without internet).<br/>- Customizable style designs (easily match corporate dark UI). |
| **Background Location** | **flutter_background_geolocation** | - Highly precise, OS-independent background GPS coordinates logging.<br/>- Low battery utilization while active in moving vehicles. |
| **Text-to-Speech (TTS)**| **flutter_tts** | - Leverages Android (Google TTS) and iOS (Siri Speech) offline synthesizers.<br/>- Zero network latency for spoken safety warnings. |
