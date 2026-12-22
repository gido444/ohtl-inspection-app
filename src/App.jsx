import { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { 
  ShieldAlert, Activity, Map, Database, Upload, Plus, 
  Trash2, Edit3, Volume2, VolumeX, Navigation, 
  Zap, Check, MapPin, Download, Save, Undo, Maximize2, Minimize2, Info
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { SUBSTATIONS, CABLES, INITIAL_TOWERS, INITIAL_SPANS, INITIAL_FAULT_LOGS, APP_SEQUENCES } from './utils/mockData';
import { locateFault } from './utils/faultEngine';
import AboutTab from './AboutTab';
// Leaflet default icon fix
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Custom Icons for Substations, Towers, and Active Faults
const substationIcon = new L.Icon({
  iconUrl: 'https://cdn-icons-png.flaticon.com/512/355/355980.png', // Factory/Gen station icon
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  popupAnchor: [0, -10]
});

const towerIcon = (insulatorType) => new L.DivIcon({
  html: `<div style="
    width: 14px; 
    height: 14px; 
    background-color: ${insulatorType === 'Tension' ? '#4facfe' : insulatorType === 'Suspension' ? '#00f2fe' : insulatorType === 'UG Cable' ? '#8c7ae6' : '#94a3b8'}; 
    border: 2px solid #080c14; 
    border-radius: 50%;
    box-shadow: 0 0 6px ${insulatorType === 'Tension' ? '#4facfe' : insulatorType === 'Suspension' ? '#00f2fe' : insulatorType === 'UG Cable' ? '#8c7ae6' : '#94a3b8'};
  "></div>`,
  className: 'custom-tower-marker',
  iconSize: [14, 14],
  iconAnchor: [7, 7]
});

const towerIconWithNumber = (insulatorType, numText) => new L.DivIcon({
  html: `<div style="
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    position: relative;
  ">
    <div style="
      width: 16px; 
      height: 16px; 
      background-color: ${insulatorType === 'Tension' ? '#4facfe' : insulatorType === 'Suspension' ? '#00f2fe' : insulatorType === 'UG Cable' ? '#8c7ae6' : '#94a3b8'}; 
      border: 2px solid #fff; 
      border-radius: 50%;
      box-shadow: 0 0 8px ${insulatorType === 'Tension' ? '#4facfe' : insulatorType === 'Suspension' ? '#00f2fe' : insulatorType === 'UG Cable' ? '#8c7ae6' : '#94a3b8'};
    "></div>
    <div style="
      position: absolute;
      top: 18px;
      background: rgba(8, 12, 20, 0.85);
      border: 1px solid var(--border-color);
      border-radius: 4px;
      padding: 1px 4px;
      font-size: 9px;
      font-weight: 700;
      color: #fff;
      white-space: nowrap;
      pointer-events: none;
      box-shadow: 0 2px 4px rgba(0,0,0,0.5);
    ">${numText}</div>
  </div>`,
  className: 'custom-tower-marker-labeled',
  iconSize: [16, 16],
  iconAnchor: [8, 8]
});

const faultIcon = new L.DivIcon({
  html: `<div class="fault-pulse-marker" style="
    width: 20px; 
    height: 20px; 
    background-color: #f53b57; 
    border: 2px solid #fff; 
    border-radius: 50%;
    box-shadow: 0 0 12px #f53b57;
    animation: pulse 1s infinite alternate;
  "></div>`,
  className: 'custom-fault-marker',
  iconSize: [20, 20],
  iconAnchor: [10, 10]
});

const carIcon = new L.Icon({
  iconUrl: 'https://cdn-icons-png.flaticon.com/512/744/744465.png', // Car icon
  iconSize: [24, 24],
  iconAnchor: [12, 12],
  popupAnchor: [0, -10]
});

// Custom pulsing blue icon for user GPS location
const userGpsIcon = new L.DivIcon({
  html: `<div style="
    width: 14px;
    height: 14px;
    background-color: #3b82f6;
    border: 2px solid #ffffff;
    border-radius: 50%;
    box-shadow: 0 0 10px #3b82f6;
  "></div>`,
  className: 'custom-user-gps-marker',
  iconSize: [14, 14],
  iconAnchor: [7, 7]
});

// Component to dynamically pan map view based on simulation or fault coordinates
const MapRecenter = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.setView([center.lat, center.lng], 13);
    }
  }, [center, map]);
  return null;
};

// Component to dynamically invalidate Leaflet size when map containers are expanded/resized
const MapResizer = ({ isExpanded }) => {
  const map = useMap();
  useEffect(() => {
    // Short timeout to allow container resizing animations to finish
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 200);
    return () => clearTimeout(timer);
  }, [isExpanded, map]);
  return null;
};

const MapClickHandler = ({ onMapClick }) => {
  useMapEvents({
    click(e) {
      onMapClick(e.latlng);
    }
  });
  return null;
};

const WhereAmIButton = ({ setExternalMarker }) => {
  const map = useMap();
  const [locating, setLocating] = useState(false);

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!('geolocation' in navigator)) {
      alert("Geolocation is not supported by your browser.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        const newPos = { lat: latitude, lng: longitude };
        map.setView([latitude, longitude], 15);
        if (setExternalMarker) {
          setExternalMarker(newPos);
        }
        setLocating(false);
      },
      (error) => {
        console.error("Where Am I Error:", error);
        alert(`Error getting location: ${error.message}`);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div className="leaflet-bottom leaflet-left" style={{ marginBottom: '50px', marginLeft: '10px', pointerEvents: 'auto' }}>
      <button 
        onClick={handleClick}
        disabled={locating}
        style={{
          background: 'rgba(20, 20, 20, 0.85)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          color: locating ? 'var(--primary)' : '#fff',
          padding: '8px 12px',
          borderRadius: '20px',
          fontSize: '11px',
          fontWeight: '600',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
          transition: 'all 0.2s',
          zIndex: 1000
        }}
      >
        <MapPin size={14} className={locating ? 'animate-spin' : ''} />
        {locating ? 'Locating...' : 'Where Am I'}
      </button>
    </div>
  );
};

// Reset View Control component to refit map viewport boundaries
const ResetViewButton = ({ bounds, defaultCenter, defaultZoom }) => {
  const map = useMap();

  const handleReset = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (bounds && bounds.length > 0) {
      try {
        map.fitBounds(bounds, { padding: [30, 30] });
      } catch (err) {
        console.error("Error resetting map bounds:", err);
        if (defaultCenter) {
          map.setView(defaultCenter, defaultZoom || 12);
        }
      }
    } else if (defaultCenter) {
      map.setView(defaultCenter, defaultZoom || 12);
    }
  };

  return (
    <div className="leaflet-bottom leaflet-left" style={{ marginBottom: '15px', marginLeft: '10px', pointerEvents: 'auto' }}>
      <button 
        onClick={handleReset}
        style={{
          background: 'rgba(20, 20, 20, 0.85)',
          backdropFilter: 'blur(10px)',
          border: '1px solid rgba(255, 255, 255, 0.1)',
          color: '#fff',
          padding: '8px 12px',
          borderRadius: '20px',
          fontSize: '11px',
          fontWeight: '600',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          cursor: 'pointer',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
          transition: 'all 0.2s',
          zIndex: 1000
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.color = 'var(--primary)';
          e.currentTarget.style.borderColor = 'rgba(0, 242, 254, 0.4)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.color = '#fff';
          e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)';
        }}
      >
        <Undo size={14} />
        Reset View
      </button>
    </div>
  );
};

// Component to fit bounds on mount after a short delay to ensure container size is resolved
const InitialBoundsFitter = ({ bounds }) => {
  const map = useMap();
  useEffect(() => {
    if (bounds && bounds.length > 0) {
      const timer = setTimeout(() => {
        map.invalidateSize();
        try {
          map.fitBounds(bounds, { padding: [30, 30] });
        } catch (err) {
          console.error("InitialBoundsFitter error:", err);
        }
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [bounds, map]);
  return null;
};



// Distance computation helper
const getDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371000; // Earth radius in meters
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return Math.round(R * c);
};

// Bearing calculation helper
/* eslint-disable-next-line no-unused-vars */
const calculateBearing = (lat1, lon1, lat2, lon2) => {
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const lat1Rad = lat1 * Math.PI / 180;
  const lat2Rad = lat2 * Math.PI / 180;
  const y = Math.sin(dLon) * Math.cos(lat2Rad);
  const x = Math.cos(lat1Rad) * Math.sin(lat2Rad) -
            Math.sin(lat1Rad) * Math.cos(lat2Rad) * Math.cos(dLon);
  let brng = Math.atan2(y, x) * 180 / Math.PI;
  return (brng + 360) % 360;
};

export default function App() {
  // LocalStorage helper
  const loadStored = (key, fallback) => {
    const item = localStorage.getItem(key);
    if (item) {
      try {
        return JSON.parse(item);
      } catch (e) {
        console.error("Failed to parse storage item: " + key, e);
      }
    }
    return fallback;
  };

  // App States
  const [activeTab, setActiveTab] = useState('dashboard');
  const [towers, setTowers] = useState(() => loadStored('ohtl_towers', INITIAL_TOWERS));
  const [spans, setSpans] = useState(() => loadStored('ohtl_spans', INITIAL_SPANS));
  const [cables, setCables] = useState(() => loadStored('ohtl_cables', CABLES));
  const [faultLogs, setFaultLogs] = useState(() => loadStored('ohtl_fault_logs', INITIAL_FAULT_LOGS));
  const [appSequences, setAppSequences] = useState(() => loadStored('ohtl_app_sequences', APP_SEQUENCES));
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [isHotspotMapExpanded, setIsHotspotMapExpanded] = useState(false);
  const [mapView, setMapView] = useState(() => localStorage.getItem('ohtl_map_view') || 'satellite');
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('ohtl_theme_mode') || 'system');

  // Shared Global Cloud Database Configuration
  const SHARED_BIN_ID = "uz6oi7it9U5VbwnxJfud4";
  const [syncStatus, setSyncStatus] = useState('connected'); // 'connected', 'syncing', 'error'
  const [syncError, setSyncError] = useState(null);

  // Sync / Offline State
  const [isSynced, setIsSynced] = useState(true);

  // Fault Locator states
  const [locatorLine, setLocatorLine] = useState('Line 1');
  const [locatorPov, setLocatorPov] = useState('MidElec');
  const [locatorDistance, setLocatorDistance] = useState(1500);
  const [locatorResult, setLocatorResult] = useState(null);

  // Geofence Driving Simulator states
  const [simSpeed, setSimSpeed] = useState(40); // km/h
  const [simIsDriving, setSimIsDriving] = useState(false); // eslint-disable-line no-unused-vars
  const [simIndex, setSimIndex] = useState(0); // eslint-disable-line no-unused-vars
  const [simLine, setSimLine] = useState('Line 1'); // eslint-disable-line no-unused-vars
  const [simBearing, setSimBearing] = useState(45); // eslint-disable-line no-unused-vars
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [simNotifications, setSimNotifications] = useState([]); // eslint-disable-line no-unused-vars
  
  // Real-Time GPS and Mock GPS state
  const [gpsMode, setGpsMode] = useState('mock'); // 'real', 'mock'
  const [gpsPosition, setGpsPosition] = useState(null); // { lat, lng }
  const [gpsSpeed, setGpsSpeed] = useState(0); // km/h
  const [gpsHeading, setGpsHeading] = useState(null); // eslint-disable-line no-unused-vars
  const [gpsError, setGpsError] = useState(null);
  const [mockGpsPosition, setMockGpsPosition] = useState(null); // { lat, lng }
  const [prevGpsPositions, setPrevGpsPositions] = useState([]);
  const [userGpsLocation, setUserGpsLocation] = useState(null); // For "Where Am I" dot
  
  // Audio state - track announced towers to avoid duplicate triggers
  const announcedTowers = useRef(new Set());

  // Database Management tab states
  const [dbSubTab, setDbSubTab] = useState('towers');
  const [editRowId, setEditRowId] = useState(null);
  const [editFormData, setEditFormData] = useState({});
  const [newRowFormData, setNewRowFormData] = useState({});
  const [showAddForm, setShowAddForm] = useState(false);

  // Application Theme Switcher Effect (Light / Dark / System Default)
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = (theme) => {
      if (theme === 'light') {
        root.classList.add('light-theme');
      } else {
        root.classList.remove('light-theme');
      }
    };

    if (themeMode === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleSystemThemeChange = (e) => {
        applyTheme(e.matches ? 'dark' : 'light');
      };
      applyTheme(mediaQuery.matches ? 'dark' : 'light');
      mediaQuery.addEventListener('change', handleSystemThemeChange);
      return () => {
        mediaQuery.removeEventListener('change', handleSystemThemeChange);
      };
    } else {
      applyTheme(themeMode);
    }
  }, [themeMode]);

  const isMounted = useRef(false);

  // Mark mounted after initial render
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  // LocalStorage Persistence Effects
  useEffect(() => {
    if (isMounted.current) {
      localStorage.setItem('ohtl_towers', JSON.stringify(towers));
      setIsSynced(false);
    }
  }, [towers]);

  useEffect(() => {
    if (isMounted.current) {
      localStorage.setItem('ohtl_spans', JSON.stringify(spans));
      setIsSynced(false);
    }
  }, [spans]);

  useEffect(() => {
    if (isMounted.current) {
      localStorage.setItem('ohtl_cables', JSON.stringify(cables));
      setIsSynced(false);
    }
  }, [cables]);

  useEffect(() => {
    if (isMounted.current) {
      localStorage.setItem('ohtl_fault_logs', JSON.stringify(faultLogs));
      setIsSynced(false);
    }
  }, [faultLogs]);

  useEffect(() => {
    if (isMounted.current) {
      localStorage.setItem('ohtl_app_sequences', JSON.stringify(appSequences));
      setIsSynced(false);
    }
  }, [appSequences]);

  useEffect(() => {
    localStorage.setItem('ohtl_theme_mode', themeMode);
  }, [themeMode]);

  useEffect(() => {
    localStorage.setItem('ohtl_map_view', mapView);
  }, [mapView]);

  // Auto-load data from global cloud on successful component mount
  useEffect(() => {
    const loadFromCloudOnMount = async () => {
      setTimeout(() => {
        setSyncStatus('connecting');
        setSyncError(null);
      }, 0);

      try {
        const res = await fetch(`https://kvdb.io/${SHARED_BIN_ID}/ohtl_data`);
        if (!res.ok) {
          throw new Error(`HTTP error! Status: ${res.status}`);
        }
        const cloudData = await res.json();
        if (cloudData && (cloudData.towers || cloudData.spans || cloudData.cables || cloudData.faultLogs)) {
          isMounted.current = false;
          if (cloudData.towers) setTowers(cloudData.towers);
          if (cloudData.spans) setSpans(cloudData.spans);
          if (cloudData.cables) setCables(cloudData.cables);
          if (cloudData.faultLogs) setFaultLogs(cloudData.faultLogs);
          if (cloudData.appSequences) setAppSequences(cloudData.appSequences);
          
          setTimeout(() => {
            isMounted.current = true;
            setIsSynced(true);
            setSyncStatus('connected');
          }, 150);
        } else {
          setTimeout(() => {
            setSyncStatus('connected');
          }, 0);
        }
      } catch (err) {
        console.error("Failed to auto-load cloud data on mount:", err);
        setTimeout(() => {
          setSyncStatus('error');
          setSyncError(err.message || String(err));
        }, 0);
      }
    };

    loadFromCloudOnMount();
  }, []);

  // Cloud backup/sync actions
  const uploadToCloud = async () => {
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const res = await fetch(`https://kvdb.io/${SHARED_BIN_ID}/ohtl_data`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          towers,
          spans,
          cables,
          faultLogs,
          appSequences,
          updatedAt: new Date().toISOString()
        })
      });

      if (!res.ok) {
        throw new Error(`HTTP error! Status: ${res.status}`);
      }

      alert("Data successfully uploaded and synchronized with the global cloud database!");
      setIsSynced(true);
      setSyncStatus('connected');
    } catch (err) {
      console.error("Error uploading to global cloud:", err);
      alert("Failed to upload: " + (err.message || String(err)));
      setSyncStatus('error');
      setSyncError(err.message || String(err));
      setIsSynced(false);
    }
  };

  const downloadFromCloud = async () => {
    if (!window.confirm("This will overwrite all local changes with the data stored on the global cloud. Proceed?")) {
      return;
    }

    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const res = await fetch(`https://kvdb.io/${SHARED_BIN_ID}/ohtl_data`);
      if (!res.ok) {
        throw new Error(`HTTP error! Status: ${res.status}`);
      }
      
      const cloudData = await res.json();
      if (cloudData && (cloudData.towers || cloudData.spans || cloudData.cables || cloudData.faultLogs)) {
        isMounted.current = false;
        if (cloudData.towers) setTowers(cloudData.towers);
        if (cloudData.spans) setSpans(cloudData.spans);
        if (cloudData.cables) setCables(cloudData.cables);
        if (cloudData.faultLogs) setFaultLogs(cloudData.faultLogs);
        if (cloudData.appSequences) setAppSequences(cloudData.appSequences);
        
        setTimeout(() => {
          isMounted.current = true;
          setIsSynced(true);
          setSyncStatus('connected');
          alert("Successfully downloaded and applied network database registry from the global cloud!");
        }, 150);
      } else {
        alert("No active network registry found on the global cloud.");
        setSyncStatus('connected');
      }
    } catch (err) {
      console.error("Error downloading from global cloud:", err);
      alert("Failed to download: " + (err.message || String(err)));
      setSyncStatus('error');
      setSyncError(err.message || String(err));
    }
  };

  const getTileUrl = () => {
    if (mapView === 'satellite') {
      return "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
    }
    if (mapView === 'streets') {
      return "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
    }
    return "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
  };

  const getTileAttribution = () => {
    if (mapView === 'satellite') {
      return 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community';
    }
    if (mapView === 'streets') {
      return '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    }
    return '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
  };

  // Calculate geofence warning radius based on speed
  // Radius scales linearly: 50m at <=20km/h up to 300m at >=80km/h
  const geofenceRadius = useMemo(() => {
    const minR = 50;
    const maxR = 300;
    const minS = 20;
    const maxS = 80;
    const speed = gpsMode === 'real' ? (gpsSpeed || 40) : simSpeed;
    if (speed <= minS) return minR;
    if (speed >= maxS) return maxR;
    return Math.round(minR + ((speed - minS) / (maxS - minS)) * (maxR - minR));
  }, [simSpeed, gpsMode, gpsSpeed]);

  // Compute stats
  const totalNetworkLength = useMemo(() => {
    const spanSum = spans.reduce((acc, s) => acc + s.length, 0);
    const cableSum = cables.reduce((acc, c) => acc + c.length, 0);
    return Math.round((spanSum + cableSum) / 1000 * 100) / 100; // km
  }, [spans, cables]);

  // Computed map bounds for reset view buttons
  const allOhtlCoords = useMemo(() => {
    const coords = towers.map(t => [t.lat, t.lng]);
    Object.values(SUBSTATIONS).forEach(sub => {
      coords.push([sub.lat, sub.lng]);
    });
    return coords;
  }, [towers]);

  const hotspotBounds = useMemo(() => {
    const coords = [];
    faultLogs.forEach(log => {
      const tower = towers.find(t => t.id === log.towerId);
      if (tower) {
        coords.push([tower.lat, tower.lng]);
      }
    });
    return coords.length > 0 ? coords : towers.map(t => [t.lat, t.lng]);
  }, [faultLogs, towers]);

  // Generate coordinate array representing the complete physical sequence of towers in the OHTL network
  const simulationRoute = useMemo(() => {
    return towers.map(t => ({
      id: t.id,
      name: t.name,
      lat: t.lat,
      lng: t.lng,
      isSubstation: ['GTPP', 'APRCO', 'APC'].includes(t.id) || t.type === 'Dead-end',
      type: t.type,
      height: t.height,
      insulatorType: t.insulatorType,
      insulatorsCount: t.insulatorsCount,
      model: t.model
    }));
  }, [towers]);

  // Active vehicle coordinates (Real device GPS, or manual mock click)
  const activeVehiclePos = useMemo(() => {
    if (gpsMode === 'real' && gpsPosition) return gpsPosition;
    if (gpsMode === 'mock' && mockGpsPosition) return mockGpsPosition;
    if (simulationRoute.length > 0) return { lat: simulationRoute[0].lat, lng: simulationRoute[0].lng };
    return { lat: 31.246, lng: 29.985 }; // Default Alexandria center
  }, [gpsMode, gpsPosition, mockGpsPosition, simulationRoute]);

  // Segment projection math to calculate past/next towers, distance to line, and span progress
  const relativeInspectionStatus = useMemo(() => {
    const route = simulationRoute;
    const pos = activeVehiclePos;
    
    if (!pos || !route || route.length < 2) return null;

    const cosLat = 0.85536; // Math.cos(31.2 * Math.PI / 180) for Alexandria

    let bestSegmentIndex = -1;
    let minDistanceToSegment = Infinity;
    let closestProjPoint = null;
    let bestT = 0;

    for (let i = 0; i < route.length - 1; i++) {
      const A = route[i];
      const B = route[i+1];

      const xA = A.lng * cosLat;
      const yA = A.lat;
      const xB = B.lng * cosLat;
      const yB = B.lat;
      const xP = pos.lng * cosLat;
      const yP = pos.lat;

      const dx = xB - xA;
      const dy = yB - yA;
      const len2 = dx * dx + dy * dy;

      let t = 0;
      if (len2 > 0) {
        t = ((xP - xA) * dx + (yP - yA) * dy) / len2;
        t = Math.max(0, Math.min(1, t));
      }

      const xClosest = xA + t * dx;
      const yClosest = yA + t * dy;

      const dxProj = xP - xClosest;
      const dyProj = yP - yClosest;
      
      const distDeg = Math.sqrt(dxProj * dxProj + dyProj * dyProj);
      const distMeters = distDeg * 111320;

      if (distMeters < minDistanceToSegment) {
        minDistanceToSegment = distMeters;
        bestSegmentIndex = i;
        bestT = t;
        closestProjPoint = {
          lat: yClosest,
          lng: xClosest / cosLat
        };
      }
    }

    if (bestSegmentIndex === -1) return null;

    const A = route[bestSegmentIndex];
    const B = route[bestSegmentIndex + 1];

    let direction = 'Forward';
    if (gpsMode !== 'sim' && prevGpsPositions.length > 1) {
      const lastPos = prevGpsPositions[prevGpsPositions.length - 2];
      const deltaX = (pos.lng - lastPos.lng) * cosLat;
      const deltaY = pos.lat - lastPos.lat;

      const segX = (B.lng - A.lng) * cosLat;
      const segY = B.lat - A.lat;

      const dot = deltaX * segX + deltaY * segY;
      if (dot < 0) {
        direction = 'Backward';
      }
    }

    let pastNode;
    let nextNode;

    if (direction === 'Forward') {
      pastNode = A;
      nextNode = B;
    } else {
      pastNode = B;
      nextNode = A;
    }

    const distanceToPast = getDistance(pos.lat, pos.lng, pastNode.lat, pastNode.lng);
    const distanceToNext = getDistance(pos.lat, pos.lng, nextNode.lat, nextNode.lng);

    return {
      segmentIndex: bestSegmentIndex,
      pastNode,
      nextNode,
      distanceToPast,
      distanceToNext,
      distanceToLine: Math.round(minDistanceToSegment),
      progressOnSpan: Math.round(bestT * 100),
      direction,
      closestProjPoint
    };
  }, [gpsMode, activeVehiclePos, simulationRoute, prevGpsPositions]);

  // Geolocation watcher for Real-Time GPS Tracking
  useEffect(() => {
    let watchId = null;
    if (gpsMode === 'real') {
      if ('geolocation' in navigator) {
        watchId = navigator.geolocation.watchPosition(
          (position) => {
            const { latitude, longitude, speed, heading } = position.coords;
            const newPos = { lat: latitude, lng: longitude };
            setGpsPosition(newPos);
            
            if (speed !== null && speed !== undefined) {
              setGpsSpeed(Math.round(speed * 3.6)); // m/s to km/h
            } else {
              // Estimate speed from successive positions
              setPrevGpsPositions(prev => {
                if (prev.length > 0) {
                  const last = prev[prev.length - 1];
                  const dist = getDistance(last.lat, last.lng, latitude, longitude);
                  const timeDiff = (Date.now() - last.timestamp) / 1000;
                  if (timeDiff > 0) {
                    const calcSpeed = (dist / timeDiff) * 3.6;
                    setGpsSpeed(Math.round(Math.min(calcSpeed, 120)));
                  }
                }
                return [...prev, { lat: latitude, lng: longitude, timestamp: Date.now() }].slice(-5);
              });
            }

            if (heading !== null && heading !== undefined) {
              setGpsHeading(heading);
            }
            setGpsError(null);
          },
          (error) => {
            console.error("GPS Watcher Error:", error);
            setGpsError(error.message);
          },
          { enableHighAccuracy: true, maximumAge: 1000, timeout: 5000 }
        );
      } else {
        setTimeout(() => {
          setGpsError("Geolocation is not supported by this browser.");
        }, 0);
      }
    } else {
      setTimeout(() => {
        setGpsPosition(null);
        setGpsSpeed(0);
        setGpsHeading(null);
        setGpsError(null);
      }, 0);
    }

    return () => {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [gpsMode]);

  // Geofencing and Speech Synthesis Triggers (Real/Mock GPS Mode)
  useEffect(() => {
    const pos = activeVehiclePos;
    if (!pos) return;

    towers.forEach(t => {
      const distance = getDistance(pos.lat, pos.lng, t.lat, t.lng);

      if (distance <= geofenceRadius && !announcedTowers.current.has(t.id)) {
        announcedTowers.current.add(t.id);
        const alertMsg = `Proximity warning! Entering ${t.name} safety geofence. Distance: ${distance} meters. Insulator: ${t.insulatorType || 'Suspension'}, Model: ${t.model || 'Unknown'}.`;

        setSimNotifications(prev => [
          { id: Date.now(), msg: alertMsg, timestamp: new Date().toLocaleTimeString() },
          ...prev.slice(0, 19)
        ]);

        if (speechEnabled) {
          const nameToSpeak = t.name.toLowerCase().includes('tower') ? t.name : `tower ${t.name}`;
          const spokenMsg = `Approaching ${nameToSpeak}. Distance: ${distance} meters.`;
          speakNotification(spokenMsg);
        }
      }
    });
  }, [activeVehiclePos, geofenceRadius, towers, speechEnabled]);

  // Hysteresis cleanup for Real/Mock modes (removes announced towers once they are driven away from)
  useEffect(() => {
    const pos = activeVehiclePos;
    if (!pos) return;

    towers.forEach(t => {
      const d = getDistance(pos.lat, pos.lng, t.lat, t.lng);
      if (d > geofenceRadius + 50) {
        if (announcedTowers.current.has(t.id)) {
          announcedTowers.current.delete(t.id);
        }
      }
    });
  }, [activeVehiclePos, geofenceRadius, towers]);

  // Reset announced towers state on mode change
  useEffect(() => {
    announcedTowers.current.clear();
  }, [gpsMode]);

  // Pre-load speech synthesis voices on mount
  useEffect(() => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  }, []);

  // Helper function for Text to Speech vocalization with natural voice selection
  function speakNotification(text) {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel(); // kill existing speeches
      const utterance = new SpeechSynthesisUtterance(text);
      
      const voices = window.speechSynthesis.getVoices();
      const preferredVoices = [
        'Google US English', 
        'Microsoft Zira', 
        'Siri', 
        'en-US-Neural', 
        'en-US', 
        'en-GB'
      ];
      
      let selectedVoice = null;
      for (const voiceName of preferredVoices) {
        selectedVoice = voices.find(v => v.name.includes(voiceName) || v.lang === voiceName);
        if (selectedVoice) break;
      }
      
      if (!selectedVoice) {
        selectedVoice = voices.find(v => v.lang.startsWith('en')) || voices[0];
      }
      
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }
      
      utterance.rate = 0.85; // Slightly slower, more clear and less robotic
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
    }
  }



  // Trigger Fault Locator calculation
  const handleLocateFault = () => {
    const res = locateFault({
      lineId: locatorLine,
      pov: locatorPov,
      distance: locatorDistance,
      appSequences
    });
    setLocatorResult(res);
  };

  // Excel / CSV File Parsing Implementation
  const handleExcelUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        
        let importedTowers = [];
        let importedSpans = [];
        let importedCables = [];
        let importedAppSequences = {};
        let importedLogs = [];

        const towersSheet = wb.Sheets["Towers"];
        const appSheet = wb.Sheets["APP"];

        if (!towersSheet) {
          alert('Failed to parse Excel workbook. Could not find a sheet named "Towers".');
          return;
        }

        const towersData = XLSX.utils.sheet_to_json(towersSheet);
        if (towersData.length === 0) {
          alert('Towers sheet is empty.');
          return;
        }

        // Determine if it is Format A (original template format) or Format B (exported database format)
        const firstRow = towersData[0];
        const isExportedFormat = firstRow && (firstRow['id'] !== undefined || firstRow['lat'] !== undefined);

        if (isExportedFormat) {
          // Format B: Parsing exported database format
          const spansSheet = wb.Sheets["Spans"];
          const cablesSheet = wb.Sheets["Cables"];
          const logsSheet = wb.Sheets["Fault Logs"] || wb.Sheets["Logs"];

          // Parse Towers
          importedTowers = towersData.map((row, idx) => {
            const rawCircuits = row.circuits;
            let circuits = [];
            if (typeof rawCircuits === 'string') {
              circuits = rawCircuits.split(/[&,]/).map(c => c.trim()).filter(Boolean);
            } else if (Array.isArray(rawCircuits)) {
              circuits = rawCircuits;
            }
            return {
              id: String(row.id !== undefined ? row.id : '').trim(),
              num: parseInt(row.num) || (idx + 1),
              name: String(row.name || '').trim() || `Tower ${row.id}`,
              type: String(row.type || '').trim(),
              height: parseFloat(row.height) || 0.0,
              lat: parseFloat(row.lat) || 31.0,
              lng: parseFloat(row.lng) || 29.7,
              insulatorType: String(row.insulatorType || '').trim(),
              insulatorsCount: parseInt(row.insulatorsCount) || 0,
              model: String(row.model || '').trim(),
              location: String(row.location || '').trim(),
              description: String(row.description || '').trim(),
              circuits: circuits,
              notes: String(row.notes || '').trim()
            };
          }).filter(t => t.id);

          // Parse Spans
          if (spansSheet) {
            const spansData = XLSX.utils.sheet_to_json(spansSheet);
            importedSpans = spansData.map(row => ({
              id: String(row.id || `S_${row.from}_${row.to}`).trim(),
              from: String(row.from || '').trim(),
              to: String(row.to || '').trim(),
              length: parseFloat(row.length) || 0.0,
              conductor: String(row.conductor || 'ACSR Zebra 400mm²').trim()
            })).filter(s => s.from && s.to);
          }

          // Parse Cables
          if (cablesSheet) {
            const cablesData = XLSX.utils.sheet_to_json(cablesSheet);
            importedCables = cablesData.map(row => ({
              id: String(row.id || `C_${row.from}_${row.to}`).trim(),
              name: String(row.name || '').trim(),
              from: String(row.from || '').trim(),
              to: String(row.to || '').trim(),
              length: parseFloat(row.length) || 0.0,
              type: String(row.type || 'XLPE Copper').trim()
            })).filter(c => c.from && c.to);
          }

          // Parse Fault Logs
          if (logsSheet) {
            const logsData = XLSX.utils.sheet_to_json(logsSheet);
            importedLogs = logsData.map(row => ({
              id: String(row.id || '').trim(),
              timestamp: String(row.timestamp || '').trim() || new Date().toISOString(),
              lineId: String(row.lineId || '').trim(),
              type: String(row.type || '').trim(),
              towerId: String(row.towerId || '').trim(),
              spanId: String(row.spanId || '').trim(),
              environment: String(row.environment || '').trim(),
              notes: String(row.notes || '').trim()
            })).filter(l => l.id);
          }
        } else {
          // Format A: Original template format
          const modelsList = [
            "UG Cable", "PSS", "AT45/90", "S+0", "S+0", "S+0", "A30+0", "SDRI", "T45-90+5", "Portal EPT 45+3",
            "Portal EPT 45", "A30+0", "s+0", "s+0", "S+0", "s+0", "A0", "S+0", "S+0", "s+5",
            "s+5", "A30+0", "S+0", "S+0", "S+0", "S+0", "A0", "S+0", "S+0", "S+0",
            "S+5", "S+0", "A30+0", "A30+0", "S+5", "A30+5", "A30+0", "A30+0", "SDR II", "T45/90",
            "PT45", "T45/90", "UG Cable", "PSS", "A60+5", "S+0", "S+0", "S+0", "S+0", "S+0",
            "A0", "S+0", "S+5", "S+0", "S+5", "UNKOWN", "AT0/45", "PSS", "UG Cable"
          ];
          towersData.forEach((row, idx) => {
            const tNum = String(row['TowerNumber'] !== undefined ? row['TowerNumber'] : '').trim();
            if (!tNum) return;

            // Coordinates
            const coordsStr = String(row['Coordinates'] || '').trim();
            let lat = 31.0, lng = 29.7;
            if (coordsStr.includes(',')) {
              const parts = coordsStr.split(',');
              lat = parseFloat(parts[0]) || 31.0;
              lng = parseFloat(parts[1]) || 29.7;
            }

            const tType = String(row['TowerType'] || '').trim();
            const height = parseFloat(row['TowerHight(m)']) || 0.0;
            const circuitsStr = String(row['Circuits'] || '').trim();
            const circuits = circuitsStr.split(/[&,]/).map(c => c.trim()).filter(Boolean);

            const towerObj = {
              id: tNum,
              num: idx + 1,
              name: tType === "Tower" ? `Tower ${tNum}` : ["PSS", "UG Cable"].includes(tType) ? `${tNum} Station` : tType === "Portal" ? `Portal ${tNum}` : tNum,
              type: ["Suspension", "Tension", "Dead-end"].includes(tType) ? tType : ["PSS", "Portal", "UG Cable"].includes(tType) ? "Dead-end" : tType,
              height: height,
              lat: lat,
              lng: lng,
              insulatorType: String(row['InsulatorType'] || '').trim(),
              insulatorsCount: parseInt(row['Number of Insulators']) || 0,
              model: String(row['TowerModel'] || '').trim() || (idx < modelsList.length ? modelsList[idx] : ""),
              location: String(row['Location'] || '').trim(),
              description: String(row['SpecialDescreption'] || '').trim(),
              circuits: circuits,
              notes: String(row['Notes'] || '').trim()
            };
            importedTowers.push(towerObj);

            // Span/Cable from same row
            const spanName = String(row['Span(m)'] || '').trim();
            const spanLength = parseFloat(row['SpanDelta(m)']) || 0.0;

            if (spanName && spanName !== "_" && spanLength > 0) {
              const isCable = tType.includes("UG") || tType.includes("Cable") || spanName.includes("GTPP") || spanName.includes("APC") || spanName.includes("APRCO");
              
              let fromNode, toNode;
              const match = spanName.match(/D\((.*?)-(.*?)\)/);
              if (match) {
                fromNode = match[1].trim();
                toNode = match[2].trim();
              } else {
                const parts = spanName.replace("D(", "").replace(")", "").split("-");
                fromNode = parts[0] ? parts[0].trim() : tNum;
                toNode = parts[1] ? parts[1].trim() : "";
              }

              if (isCable) {
                importedCables.push({
                  id: `C_${fromNode}_${toNode}`,
                  name: spanName,
                  from: fromNode,
                  to: toNode,
                  length: spanLength,
                  type: String(row['InsulatorType'] || '').trim() || "XLPE Copper"
                });
              } else {
                importedSpans.push({
                  id: `S_${fromNode}_${toNode}`,
                  from: fromNode,
                  to: toNode,
                  length: spanLength,
                  conductor: "ACSR Zebra 400mm²"
                });
              }
            }
          });
        }

        // Parse APP sequences
        if (appSheet) {
          const appData = XLSX.utils.sheet_to_json(appSheet, { header: 1 });
          const povMapping = {
            0: { name: "APC to GTPP (Line 2 - APC POV)", lineId: "Line 2", pov: "APC" },
            2: { name: "APC to GTPP (Line 2 - APC Backup)", lineId: "Line 2", pov: "APC_Backup" },
            4: { name: "APRCO to GTPP (Line 1 - APRCO POV)", lineId: "Line 1", pov: "APRCO" },
            6: { name: "APRCO to APC (Line 3 - APRCO POV)", lineId: "Line 3", pov: "APRCO" },
            8: { name: "GTPP to APRCO (Line 1 - GTPP POV)", lineId: "Line 1", pov: "GTPP" },
            10: { name: "GTPP to APC (Line 2 - GTPP POV)", lineId: "Line 2", pov: "GTPP" }
          };

          for (let colIdx = 0; colIdx < 12; colIdx += 2) {
            const groupInfo = povMapping[colIdx];
            if (!groupInfo) continue;

            const seqList = [];
            for (let rowIdx = 1; rowIdx < appData.length; rowIdx++) {
              const row = appData[rowIdx];
              if (!row) continue;
              const spanName = String(row[colIdx] || '').trim();
              const spanLenVal = row[colIdx + 1];
              if (!spanName || spanLenVal === undefined || spanLenVal === '') continue;

              const spanLen = parseFloat(spanLenVal) || 0.0;
              
              let fromNode = "", toNode = "";
              const match = spanName.match(/D\((.*?)-(.*?)\)/);
              if (match) {
                fromNode = match[1].trim();
                toNode = match[2].trim();
              } else {
                const parts = spanName.replace("D(", "").replace(")", "").split("-");
                fromNode = parts[0] ? parts[0].trim() : "";
                toNode = parts[1] ? parts[1].trim() : "";
              }

              const fromTower = importedTowers.find(t => t.id === fromNode);
              const toTower = importedTowers.find(t => t.id === toNode);
              const fromCoords = fromTower ? { lat: fromTower.lat, lng: fromTower.lng } : { lat: 31.0, lng: 29.7 };
              const toCoords = toTower ? { lat: toTower.lat, lng: toTower.lng } : { lat: 31.0, lng: 29.7 };

              seqList.push({
                name: spanName,
                from: fromNode,
                to: toNode,
                length: spanLen,
                fromCoords: fromCoords,
                toCoords: toCoords,
                type: (spanName.includes("UG") || spanName.includes("GTPP") || spanName.includes("APC") || spanName.includes("APRCO") || spanLen > 600) ? "cable" : "span"
              });
            }

            importedAppSequences[groupInfo.name] = {
              lineId: groupInfo.lineId,
              pov: groupInfo.pov,
              segments: seqList
            };
          }
        }

        const fallbackLogs = [
          { id: 'FL001', timestamp: new Date().toISOString(), lineId: 'Line 1', type: 'Single Phase to Ground (A-G)', towerId: '48N', spanId: 'S_49N_48N', environment: 'Bird Nesting / Droppings', notes: 'Flashover on suspension insulator string near fisheries belt.' },
          { id: 'FL002', timestamp: new Date().toISOString(), lineId: 'Line 1', type: 'Three Phase (A-B-C)', towerId: '32', spanId: 'S_33_32', environment: 'Heavy Sandstorm', notes: 'Phase-to-phase contact due to high galloping. Retensioned.' },
          { id: 'FL003', timestamp: new Date().toISOString(), lineId: 'Line 2', type: 'Phase to Phase (B-C)', towerId: '25', spanId: 'S_26_25', environment: 'Heavy Industrial Pollution', notes: 'Pollution flashover in wood storage area. Insulator washing completed.' }
        ];

        setTowers(importedTowers);
        setSpans(importedSpans.length > 0 ? importedSpans : []);
        setCables(importedCables.length > 0 ? importedCables : []);
        setFaultLogs(importedLogs.length > 0 ? importedLogs : fallbackLogs);
        if (Object.keys(importedAppSequences).length > 0) {
          setAppSequences(importedAppSequences);
        }
        
        setIsSynced(false);

        alert(`Successfully imported database from workbook! Found: ${importedTowers.length} Towers/Stations, ${importedSpans.length} Overhead Spans, ${importedCables.length} Cable segments, and ${Object.keys(importedAppSequences).length} Protection Relay Sequences.`);
      } catch (err) {
        console.error(err);
        alert('Failed to parse Excel workbook. Please verify the file formats and sheet titles (must contain "Towers" and "APP" sheets).');
      }
    };
    reader.readAsBinaryString(file);
  };

  // Mock template exporter
  const exportTemplate = () => {
    const wb = XLSX.utils.book_new();
    
    // Prepare structures
    const towersExport = towers.map(t => ({
      id: t.id,
      num: t.num,
      name: t.name,
      type: t.type,
      height: t.height,
      lat: t.lat,
      lng: t.lng,
      insulatorType: t.insulatorType,
      insulatorsCount: t.insulatorsCount,
      model: t.model,
      location: t.location,
      description: t.description,
      circuits: Array.isArray(t.circuits) ? t.circuits.join(', ') : t.circuits,
      notes: t.notes
    }));

    const towersWS = XLSX.utils.json_to_sheet(towersExport);
    const spansWS = XLSX.utils.json_to_sheet(spans);
    const cablesWS = XLSX.utils.json_to_sheet(cables);
    const logsWS = XLSX.utils.json_to_sheet(faultLogs);

    XLSX.utils.book_append_sheet(wb, towersWS, 'Towers');
    XLSX.utils.book_append_sheet(wb, spansWS, 'Spans');
    XLSX.utils.book_append_sheet(wb, cablesWS, 'Cables');
    XLSX.utils.book_append_sheet(wb, logsWS, 'Fault Logs');

    // Build the APP sheet from appSequences state
    const appSequencesKeys = [
      "APC to GTPP (Line 2 - APC POV)",
      "APC to GTPP (Line 2 - APC Backup)",
      "APRCO to GTPP (Line 1 - APRCO POV)",
      "APRCO to APC (Line 3 - APRCO POV)",
      "GTPP to APRCO (Line 1 - GTPP POV)",
      "GTPP to APC (Line 2 - GTPP POV)"
    ];

    let maxLen = 0;
    appSequencesKeys.forEach(key => {
      const seq = appSequences[key];
      if (seq && seq.segments && seq.segments.length > maxLen) {
        maxLen = seq.segments.length;
      }
    });

    if (maxLen > 0) {
      const appRows = [];
      for (let rowIdx = 0; rowIdx < maxLen; rowIdx++) {
        const rowObj = {};
        appSequencesKeys.forEach((key, colIdx) => {
          const seq = appSequences[key];
          const seg = seq && seq.segments ? seq.segments[rowIdx] : null;
          const towerCol = colIdx === 0 ? "Tower" : `Tower.${colIdx}`;
          const spanCol = colIdx === 0 ? "SPAN" : `SPAN.${colIdx}`;
          rowObj[towerCol] = seg ? seg.name : "";
          rowObj[spanCol] = seg ? seg.length : "";
        });
        appRows.push(rowObj);
      }
      const appWS = XLSX.utils.json_to_sheet(appRows);
      XLSX.utils.book_append_sheet(wb, appWS, 'APP');
    }

    XLSX.writeFile(wb, 'midelec_ohtl_network_db.xlsx');
  };

  // CRUD Implementations
  const handleEditClick = (row) => {
    setEditRowId(row.id);
    setEditFormData({ ...row });
  };

  const handleEditChange = (e, field) => {
    const val = e.target.type === 'number' ? parseFloat(e.target.value) : e.target.value;
    setEditFormData(prev => ({ ...prev, [field]: val }));
  };

  const handleSaveEdit = () => {
    if (dbSubTab === 'towers') {
      setTowers(prev => prev.map(item => item.id === editRowId ? editFormData : item));
    } else if (dbSubTab === 'spans') {
      setSpans(prev => prev.map(item => item.id === editRowId ? editFormData : item));
    } else if (dbSubTab === 'cables') {
      setCables(prev => prev.map(item => item.id === editRowId ? editFormData : item));
    } else if (dbSubTab === 'logs') {
      setFaultLogs(prev => prev.map(item => item.id === editRowId ? editFormData : item));
    }
    setEditRowId(null);
    setIsSynced(false);
  };

  const handleDeleteRow = (id) => {
    if (window.confirm("Are you sure you want to delete this asset from the registry?")) {
      if (dbSubTab === 'towers') {
        setTowers(prev => prev.filter(item => item.id !== id));
      } else if (dbSubTab === 'spans') {
        setSpans(prev => prev.filter(item => item.id !== id));
      } else if (dbSubTab === 'cables') {
        setCables(prev => prev.filter(item => item.id !== id));
      } else if (dbSubTab === 'logs') {
        setFaultLogs(prev => prev.filter(item => item.id !== id));
      }
      setIsSynced(false);
    }
  };

  const handleAddRow = () => {
    const newId = dbSubTab === 'towers' ? newRowFormData.id || `T${towers.length + 1}` :
                  dbSubTab === 'spans' ? newRowFormData.id || `S_${newRowFormData.from}_${newRowFormData.to}` :
                  dbSubTab === 'cables' ? newRowFormData.id || `C_NEW_${Date.now().toString().slice(-4)}` :
                  `FL${Math.round(100 + Math.random() * 900)}`;

    const rowToAdd = { id: newId, ...newRowFormData };

    if (dbSubTab === 'towers') {
      rowToAdd.num = parseInt(rowToAdd.num || towers.length + 1);
      rowToAdd.height = parseFloat(rowToAdd.height || 40);
      rowToAdd.lat = parseFloat(rowToAdd.lat || 30.1);
      rowToAdd.lng = parseFloat(rowToAdd.lng || 31.4);
      setTowers(prev => [...prev, rowToAdd]);
    } else if (dbSubTab === 'spans') {
      rowToAdd.length = parseFloat(rowToAdd.length || 250);
      setSpans(prev => [...prev, rowToAdd]);
    } else if (dbSubTab === 'cables') {
      rowToAdd.length = parseFloat(rowToAdd.length || 500);
      setCables(prev => [...prev, rowToAdd]);
    } else if (dbSubTab === 'logs') {
      rowToAdd.timestamp = rowToAdd.timestamp || new Date().toISOString();
      setFaultLogs(prev => [rowToAdd, ...prev]);
    }

    setNewRowFormData({});
    setShowAddForm(false);
    setIsSynced(false);
  };

  // Sync back to cloud (KVdb shared database)
  const handleCloudSync = () => {
    uploadToCloud();
  };

  // Reset database back to default templates
  const handleResetDb = () => {
    if (window.confirm("Restore default 56 towers network template? This will discard custom uploads.")) {
      setTowers(INITIAL_TOWERS);
      setSpans(INITIAL_SPANS);
      setCables(CABLES);
      setFaultLogs(INITIAL_FAULT_LOGS);
      setAppSequences(APP_SEQUENCES);
      setIsSynced(true);
    }
  };

  // Calculate dynamic risk breakdown from active fault logs
  const calculateRisks = () => {
    let industrial = 0;
    let salt = 0;
    let birds = 0;
    
    faultLogs.forEach(log => {
      const text = `${log.environment || ''} ${log.notes || ''} ${log.type || ''}`.toLowerCase();
      const tNumMatch = log.towerId ? log.towerId.match(/\d+/) : null;
      const tNum = tNumMatch ? parseInt(tNumMatch[0]) : null;

      const isIndustrial = text.includes('dust') || text.includes('pollution') || text.includes('industrial') || text.includes('sandstorm') || (tNum !== null && tNum >= 20 && tNum <= 30);
      const isSalt = text.includes('salt') || text.includes('sea') || text.includes('marine') || text.includes('spray') || (tNum !== null && tNum >= 1 && tNum <= 5);
      const isBirds = text.includes('bird') || text.includes('nest') || text.includes('droppings') || (tNum !== null && tNum >= 8 && tNum <= 15);

      if (isIndustrial) industrial++;
      if (isSalt) salt++;
      if (isBirds) birds++;
    });

    const total = faultLogs.length || 1;
    return {
      industrial: Math.round((industrial / total) * 100),
      salt: Math.round((salt / total) * 100),
      birds: Math.round((birds / total) * 100)
    };
  };

  const risks = calculateRisks();

  return (
    <div className="app-container">
      {/* Sidebar/Bottom Navigation */}
      <nav className="app-navbar">
        <button className={`nav-item ${activeTab === 'dashboard' ? 'active' : ''}`} onClick={() => setActiveTab('dashboard')}>
          <div className="nav-icon-wrapper">
            <Activity />
          </div>
          <span>Status</span>
        </button>

        <button className={`nav-item ${activeTab === 'locator' ? 'active' : ''}`} onClick={() => setActiveTab('locator')}>
          <div className="nav-icon-wrapper">
            <ShieldAlert />
          </div>
          <span>Fault Loc</span>
        </button>

        <button className={`nav-item ${activeTab === 'geofence' ? 'active' : ''}`} onClick={() => setActiveTab('geofence')}>
          <div className="nav-icon-wrapper">
            <Navigation />
          </div>
          <span>Inspection</span>
        </button>

        <button className={`nav-item ${activeTab === 'heatmap' ? 'active' : ''}`} onClick={() => setActiveTab('heatmap')}>
          <div className="nav-icon-wrapper">
            <Map />
          </div>
          <span>Hotspots</span>
        </button>

        <button className={`nav-item ${activeTab === 'database' ? 'active' : ''}`} onClick={() => setActiveTab('database')}>
          <div className="nav-icon-wrapper">
            <Database />
          </div>
          <span>Database</span>
        </button>

        <button className={`nav-item ${activeTab === 'about' ? 'active' : ''}`} onClick={() => setActiveTab('about')}>
          <div className="nav-icon-wrapper">
            <Info />
          </div>
          <span>About Me</span>
        </button>
      </nav>

      <div className="app-main-wrapper">
        {/* App Header */}
        <header className="app-header">
          <div className="brand">
            <ShieldAlert className="brand-logo" />
            <div>
              <h1>MidElec OHTL</h1>
              <div className="brand-sub">66kV Ring Inspector</div>
            </div>
          </div>
          <div className="sync-actions" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <select
              className="form-select theme-select"
              style={{
                padding: '4px 8px',
                fontSize: '11px',
                width: 'auto',
                margin: 0,
                height: '26px',
                background: 'var(--bg-surface-elevated)',
                border: '1px solid var(--border-color)',
                color: 'var(--text-primary)',
                borderRadius: '6px',
                cursor: 'pointer'
              }}
              value={themeMode}
              onChange={e => setThemeMode(e.target.value)}
            >
              <option value="system">💻 System Theme</option>
              <option value="light">☀️ Light Theme</option>
              <option value="dark">🌙 Dark Theme</option>
            </select>
            {!isSynced && (
              <button className="sub-tab-btn active" style={{ padding: '4px 8px', display: 'flex', gap: '4px' }} onClick={handleCloudSync}>
                <Save size={12} /> Sync
              </button>
            )}
            <span className="sync-badge" style={{ 
              color: isSynced ? 'var(--success)' : 'var(--warning)',
              backgroundColor: isSynced ? 'rgba(5, 196, 107, 0.15)' : 'rgba(255, 177, 66, 0.15)',
              borderColor: isSynced ? 'rgba(5, 196, 107, 0.3)' : 'rgba(255, 177, 66, 0.3)'
            }}>
              {isSynced ? 'Cloud Synced' : 'Changes Pending'}
            </span>
          </div>
        </header>

        {/* Main App Content Viewport */}
        <main className="app-content">
        
        {/* TABS 1: DASHBOARD VIEW */}
        {activeTab === 'dashboard' && (
          <div className="tab-pane dashboard-layout animate-fade">
            <div className="card">
              <div className="card-title">
                <Activity /> System Telemetry
              </div>
              <div className="stats-grid">
                <div className="stat-box">
                  <div className="stat-val">{towers.length}</div>
                  <div className="stat-label">Towers</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val">{totalNetworkLength} km</div>
                  <div className="stat-label">Ring Loop</div>
                </div>
              </div>
              <div className="stats-grid">
                <div className="stat-box">
                  <div className="stat-val" style={{ color: 'var(--accent)' }}>{faultLogs.length}</div>
                  <div className="stat-label">Fault History</div>
                </div>
                <div className="stat-box">
                  <div className="stat-val" style={{ color: 'var(--success)' }}>66 kV</div>
                  <div className="stat-label">Nominal Volt</div>
                </div>
              </div>
              
              <div className="health-meter">
                <div className="stat-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Network Health Index</span>
                  <span style={{ color: 'var(--primary)' }}>92% Excellent</span>
                </div>
                <div className="meter-track">
                  <div className="meter-fill" style={{ width: '92%' }}></div>
                </div>
              </div>
            </div>

            <div className={`card ${isMapExpanded ? 'expanded-map-card' : ''}`}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div className="card-title" style={{ margin: 0 }}><Map /> Spatial Ring Topology</div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <select 
                    className="form-select" 
                    style={{ padding: '4px 8px', fontSize: '11px', width: 'auto', margin: 0 }}
                    value={mapView}
                    onChange={e => setMapView(e.target.value)}
                  >
                    <option value="dark">Dark Theme</option>
                    <option value="streets">Streets Map</option>
                    <option value="satellite">Satellite View</option>
                  </select>
                  <button 
                    className="sub-tab-btn" 
                    style={{ padding: '4px 8px', margin: 0, display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid var(--border-color)' }}
                    onClick={() => setIsMapExpanded(!isMapExpanded)}
                  >
                    {isMapExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                    {isMapExpanded ? 'Restore' : 'Expand'}
                  </button>
                </div>
              </div>
              
              {/* Leaflet map implementation */}
              <MapContainer bounds={allOhtlCoords} scrollWheelZoom={false}>
                <TileLayer
                  attribution={getTileAttribution()}
                  url={getTileUrl()}
                />
                <MapResizer isExpanded={isMapExpanded} />
                <InitialBoundsFitter bounds={allOhtlCoords} />
                {/* Draw Substations */}
                {Object.values(SUBSTATIONS).map(sub => (
                  <Marker key={sub.id} position={[sub.lat, sub.lng]} icon={substationIcon}>
                    <Popup>
                      <strong>{sub.name}</strong><br/>
                      Type: {sub.type}<br/>
                      GPS: {sub.lat.toFixed(4)}, {sub.lng.toFixed(4)}
                    </Popup>
                  </Marker>
                ))}
                
                {/* Draw Spans (Lines) */}
                {spans.map(span => {
                  const fromT = towers.find(t => t.id === span.from);
                  const toT = towers.find(t => t.id === span.to);
                  if (!fromT || !toT) return null;
                  return (
                    <Polyline 
                      key={span.id} 
                      positions={[[fromT.lat, fromT.lng], [toT.lat, toT.lng]]} 
                      color="rgba(0, 242, 254, 0.6)" 
                      weight={3}
                    />
                  );
                })}

                {/* Draw Cable segments */}
                {cables.map(cable => {
                  const fromSub = SUBSTATIONS[cable.from];
                  const toT = towers.find(t => t.id === cable.to);
                  // also handles reversed POV definitions
                  const startPoint = fromSub ? [fromSub.lat, fromSub.lng] : (() => {
                    const t = towers.find(x => x.id === cable.from);
                    return t ? [t.lat, t.lng] : null;
                  })();
                  const endPoint = toT ? [toT.lat, toT.lng] : (() => {
                    const s = SUBSTATIONS[cable.to];
                    return s ? [s.lat, s.lng] : null;
                  })();
                  
                  if (!startPoint || !endPoint) return null;
                  return (
                    <Polyline 
                      key={cable.id} 
                      positions={[startPoint, endPoint]} 
                      color="#8c7ae6" 
                      dashArray="5, 8"
                      weight={4}
                    />
                  );
                })}

                {/* Draw Towers */}
                {towers.map(t => (
                  <Marker key={t.id} position={[t.lat, t.lng]} icon={towerIcon(t.insulatorType)}>
                    <Popup>
                      <strong>{t.name}</strong> (Model: {t.model || t.type})<br/>
                      Insulator: {t.insulatorType || '-'}{t.insulatorsCount ? ` (${t.insulatorsCount} units)` : ''}<br/>
                      Height: {t.height}m | Circuits: {t.circuits ? t.circuits.join(' & ') : t.lineId}<br/>
                      GPS: {t.lat.toFixed(4)}, {t.lng.toFixed(4)}
                    </Popup>
                  </Marker>
                ))}

                {/* Where Am I Button */}
                <WhereAmIButton setExternalMarker={setUserGpsLocation} />

                {/* Reset View Button */}
                <ResetViewButton bounds={allOhtlCoords} defaultCenter={[31.0850, 29.8000]} defaultZoom={12} />

                {/* User GPS location marker */}
                {userGpsLocation && (
                  <Marker position={[userGpsLocation.lat, userGpsLocation.lng]} icon={userGpsIcon}>
                    <Popup>
                      <strong>Your Current Location</strong>
                    </Popup>
                  </Marker>
                )}
              </MapContainer>

              <div style={{ marginTop: '10px', display: 'flex', gap: '10px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--text-secondary)' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ display: 'inline-block', width: '10px', height: '10px', backgroundColor: '#00f2fe', borderRadius: '50%', boxShadow: '0 0 4px #00f2fe' }}></span> Suspension Insulator
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ display: 'inline-block', width: '10px', height: '10px', backgroundColor: '#4facfe', borderRadius: '50%', boxShadow: '0 0 4px #4facfe' }}></span> Tension Insulator
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ display: 'inline-block', width: '10px', height: '10px', backgroundColor: '#8c7ae6', borderRadius: '50%', boxShadow: '0 0 4px #8c7ae6' }}></span> UG Cable Termination
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <span style={{ display: 'inline-block', width: '10px', height: '10px', backgroundColor: '#94a3b8', borderRadius: '50%', boxShadow: '0 0 4px #94a3b8' }}></span> Other/None
                </span>
              </div>
            </div>
          </div>
        )}

        {/* TABS 2: FAULT LOCATOR TOOL */}
        {activeTab === 'locator' && (() => {
          const getTowerCoordsAndInfo = (id) => {
            if (!id) return null;
            const t = towers.find(x => x.id === id);
            if (t) {
              return {
                lat: t.lat,
                lng: t.lng,
                num: t.num || t.id,
                name: t.name || t.id,
                insulatorType: t.insulatorType
              };
            }
            const sub = SUBSTATIONS[id];
            if (sub) {
              return {
                lat: sub.lat,
                lng: sub.lng,
                num: sub.id,
                name: sub.name,
                insulatorType: 'Substation'
              };
            }
            return null;
          };

          const preTowerInfo = locatorResult?.success ? getTowerCoordsAndInfo(locatorResult.from) : null;
          const postTowerInfo = locatorResult?.success ? getTowerCoordsAndInfo(locatorResult.to) : null;
          const faultSpanDistance = (preTowerInfo && postTowerInfo) 
            ? getDistance(preTowerInfo.lat, preTowerInfo.lng, postTowerInfo.lat, postTowerInfo.lng) 
            : 300;
          const faultPercentage = (faultSpanDistance > 0 && locatorResult?.relativeOffset !== undefined)
            ? Math.min(100, Math.round((locatorResult.relativeOffset / faultSpanDistance) * 100))
            : 50;

          return (
            <div className="tab-pane fault-locator-layout animate-fade">
              <div className="card">
                <div className="card-title">
                  <ShieldAlert /> Fault Locator Engine
                </div>
                
                <div className="form-group">
                  <label>Target Line Network</label>
                  <select className="form-select" value={locatorLine} onChange={e => {
                    setLocatorLine(e.target.value);
                    setLocatorPov(e.target.value === 'Line 3' ? 'APRCO' : 'MidElec');
                  }}>
                    <option value="Line 1">Line 1 (Midelec - APRCO)</option>
                    <option value="Line 2">Line 2 (Midelec - APC)</option>
                    <option value="Line 3">Line 3 (APRCO - APC)</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Point of View (POV) Relay Substation</label>
                  <select className="form-select" value={locatorPov} onChange={e => setLocatorPov(e.target.value)}>
                    {locatorLine === 'Line 1' && (
                      <>
                        <option value="MidElec">MidElec Protection Relay</option>
                        <option value="APRCO">APRCO Protection Relay</option>
                        <option value="APC">APC Protection Relay (via Line 3 loop)</option>
                      </>
                    )}
                    {locatorLine === 'Line 2' && (
                      <>
                        <option value="MidElec">MidElec Protection Relay</option>
                        <option value="APC">APC Protection Relay</option>
                        <option value="APRCO">APRCO Protection Relay (via Line 3 loop)</option>
                      </>
                    )}
                    {locatorLine === 'Line 3' && (
                      <>
                        <option value="APRCO">APRCO Protection Relay</option>
                        <option value="APC">APC Protection Relay</option>
                        <option value="MidElec">MidElec Protection Relay (via loop)</option>
                      </>
                    )}
                  </select>
                </div>

                <div className="form-group">
                  <label>Distance to Fault reported by Relay (Df - meters)</label>
                  <input 
                    type="number" 
                    className="form-input" 
                    value={locatorDistance} 
                    min="0"
                    max="15000"
                    onChange={e => setLocatorDistance(parseFloat(e.target.value) || 0)} 
                  />
                </div>

                <button className="btn-primary" onClick={handleLocateFault}>
                  <Navigation size={18} /> Pinpoint Fault Location
                </button>

                {locatorResult && (
                  <div className="result-box">
                    {locatorResult.success ? (
                      <>
                        <div className="result-header">
                          <Zap size={16} /> Fault Located!
                        </div>
                        <div className="result-body">
                          <p style={{ fontWeight: '600', color: 'var(--text-primary)', marginBottom: '8px' }}>
                            {locatorResult.description}
                          </p>
                          <p>Segment Name: {locatorResult.segmentName}</p>
                          <p>Span Endpoints: {locatorResult.from} to {locatorResult.to}</p>
                          <p>Offset from POV start: {locatorResult.relativeOffset} m</p>
                          <p>Total Line Length: {locatorResult.totalLineLength} m</p>
                          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                            Estimated coordinates: {locatorResult.faultCoords.lat.toFixed(6)}, {locatorResult.faultCoords.lng.toFixed(6)}
                          </div>
                        </div>

                        {/* Visual Span Schematic Plot */}
                        {preTowerInfo && postTowerInfo && (
                          <div className="fault-schematic-plot" style={{
                            marginTop: '15px',
                            padding: '16px',
                            background: 'var(--bg-surface-elevated)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '12px'
                          }}>
                            <div style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Activity size={12} /> Fault Span Schematic Plot
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', margin: '20px 0', padding: '0 10px' }}>
                              {/* Left Tower */}
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 2 }}>
                                <div style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '50%',
                                  background: 'var(--secondary)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  border: '3px solid var(--bg-surface-elevated)',
                                  boxShadow: '0 0 10px var(--secondary)'
                                }}>
                                  <span style={{ fontSize: '10px', fontWeight: '800', color: '#fff' }}>{preTowerInfo.num}</span>
                                </div>
                                <span style={{ fontSize: '11px', marginTop: '6px', fontWeight: '600', color: 'var(--text-primary)' }}>Tower {preTowerInfo.num}</span>
                                <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>0 m</span>
                              </div>

                              {/* Line with Fault marker */}
                              <div style={{
                                position: 'absolute',
                                left: '40px',
                                right: '40px',
                                height: '6px',
                                background: 'var(--text-muted)',
                                borderRadius: '3px',
                                top: '11px',
                                zIndex: 1
                              }}>
                                {/* Red Fault indicator at relative distance */}
                                <div style={{
                                  position: 'absolute',
                                  left: `${faultPercentage}%`,
                                  top: '50%',
                                  transform: 'translate(-50%, -50%)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'center'
                                }}>
                                  <div className="fault-pulse-marker" style={{
                                    width: '16px',
                                    height: '16px',
                                    backgroundColor: 'var(--accent)',
                                    border: '2px solid #fff',
                                    borderRadius: '50%',
                                    boxShadow: '0 0 12px var(--accent)'
                                  }}></div>
                                  <span style={{
                                    position: 'absolute',
                                    top: '-20px',
                                    background: 'var(--accent)',
                                    color: '#fff',
                                    fontSize: '9px',
                                    fontWeight: '700',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                    whiteSpace: 'nowrap',
                                    boxShadow: '0 2px 4px rgba(0,0,0,0.3)'
                                  }}>
                                    FAULT @ {locatorResult.relativeOffset}m
                                  </span>
                                </div>
                              </div>

                              {/* Right Tower */}
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', zIndex: 2 }}>
                                <div style={{
                                  width: '28px',
                                  height: '28px',
                                  borderRadius: '50%',
                                  background: 'var(--primary)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  border: '3px solid var(--bg-surface-elevated)',
                                  boxShadow: '0 0 10px var(--primary)'
                                }}>
                                  <span style={{ fontSize: '10px', fontWeight: '800', color: '#fff' }}>{postTowerInfo.num}</span>
                                </div>
                                <span style={{ fontSize: '11px', marginTop: '6px', fontWeight: '600', color: 'var(--text-primary)' }}>Tower {postTowerInfo.num}</span>
                                <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                                  {faultSpanDistance} m
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="result-header" style={{ color: 'var(--accent)' }}>
                          <ShieldAlert size={16} /> Location Error
                        </div>
                        <div className="result-body">
                          {locatorResult.error} (Total length: {locatorResult.totalLength} m)
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {locatorResult?.success && (() => {
                const locatorBounds = [
                  ...(locatorResult?.faultCoords ? [[locatorResult.faultCoords.lat, locatorResult.faultCoords.lng]] : []),
                  ...(preTowerInfo ? [[preTowerInfo.lat, preTowerInfo.lng]] : []),
                  ...(postTowerInfo ? [[postTowerInfo.lat, postTowerInfo.lng]] : [])
                ];
                return (
                  <div className="card locator-map-card" style={{ padding: 0, overflow: 'hidden' }}>
                    <MapContainer bounds={locatorBounds} scrollWheelZoom={false}>
                      <TileLayer
                        attribution={getTileAttribution()}
                        url={getTileUrl()}
                      />
                      <MapRecenter center={locatorResult.faultCoords} />
                      <InitialBoundsFitter bounds={locatorBounds} />
                      
                      {/* Draw Spans (Lines) */}
                      {spans.map(span => {
                        const fromT = towers.find(t => t.id === span.from);
                        const toT = towers.find(t => t.id === span.to);
                        if (!fromT || !toT) return null;
                        return (
                          <Polyline key={span.id} positions={[[fromT.lat, fromT.lng], [toT.lat, toT.lng]]} color="#3a4f7c" weight={2} />
                        );
                      })}

                      {/* Draw Pre and Post Towers on the Map */}
                      {preTowerInfo && (
                        <Marker position={[preTowerInfo.lat, preTowerInfo.lng]} icon={towerIconWithNumber(preTowerInfo.insulatorType, preTowerInfo.num)}>
                          <Popup>
                            <strong>Tower {preTowerInfo.num} (Before Fault)</strong><br/>
                            Name: {preTowerInfo.name}<br/>
                            Insulator: {preTowerInfo.insulatorType}
                          </Popup>
                        </Marker>
                      )}

                      {postTowerInfo && (
                        <Marker position={[postTowerInfo.lat, postTowerInfo.lng]} icon={towerIconWithNumber(postTowerInfo.insulatorType, postTowerInfo.num)}>
                          <Popup>
                            <strong>Tower {postTowerInfo.num} (After Fault)</strong><br/>
                            Name: {postTowerInfo.name}<br/>
                            Insulator: {postTowerInfo.insulatorType}
                          </Popup>
                        </Marker>
                      )}
                      
                      {/* Highlight Fault location */}
                      <Marker position={[locatorResult.faultCoords.lat, locatorResult.faultCoords.lng]} icon={faultIcon}>
                        <Popup>
                          <strong>Estimated Fault Point</strong><br/>
                          {locatorResult.segmentName}<br/>
                          +{locatorResult.relativeOffset}m past {locatorResult.from}
                        </Popup>
                      </Marker>

                      {/* Where Am I Button */}
                      <WhereAmIButton setExternalMarker={setUserGpsLocation} />

                      {/* Reset View Button */}
                      <ResetViewButton 
                        bounds={locatorBounds} 
                        defaultCenter={locatorResult?.faultCoords ? [locatorResult.faultCoords.lat, locatorResult.faultCoords.lng] : [31.0850, 29.8000]} 
                        defaultZoom={14} 
                      />

                      {/* User GPS location marker */}
                      {userGpsLocation && (
                        <Marker position={[userGpsLocation.lat, userGpsLocation.lng]} icon={userGpsIcon}>
                          <Popup>
                            <strong>Your Current Location</strong>
                          </Popup>
                        </Marker>
                      )}
                    </MapContainer>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* TABS 3: GEOFENCE SIMULATOR */}
        {activeTab === 'geofence' && (
          <div className="tab-pane inspection-hud-layout animate-fade">
            {/* Driver HUD Card - Top Area */}
            <div className="card driver-hud-card" style={{ marginBottom: '16px' }}>
              <div className="hud-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div className="hud-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: '700', fontSize: '15px' }}>
                  <Navigation size={18} style={{ color: 'var(--primary)', transform: 'rotate(45deg)' }} /> 
                  <span style={{ letterSpacing: '0.05em', textTransform: 'uppercase' }}>Driver Navigator HUD</span>
                </div>
                {relativeInspectionStatus ? (
                  <span className={`hud-badge ${relativeInspectionStatus.distanceToLine <= 50 ? 'aligned' : 'deviation'}`} style={{
                    fontSize: '11px', 
                    padding: '3px 8px', 
                    borderRadius: '12px', 
                    fontWeight: '600',
                    background: relativeInspectionStatus.distanceToLine <= 50 ? 'rgba(5, 196, 107, 0.15)' : 'rgba(255, 177, 66, 0.15)',
                    color: relativeInspectionStatus.distanceToLine <= 50 ? 'var(--success)' : 'var(--warning)',
                    border: relativeInspectionStatus.distanceToLine <= 50 ? '1px solid rgba(5, 196, 107, 0.3)' : '1px solid rgba(255, 177, 66, 0.3)'
                  }}>
                    {relativeInspectionStatus.distanceToLine <= 50 ? '● ALIGNED WITH LINE' : '▲ OFF-TRACK DEVIATION'} ({relativeInspectionStatus.distanceToLine}m)
                  </span>
                ) : (
                  <span className="hud-badge inactive" style={{ fontSize: '11px', padding: '3px 8px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', color: 'var(--text-muted)' }}>
                    ● WAITING FOR COORDINATES
                  </span>
                )}
              </div>

              {relativeInspectionStatus ? (
                <div className="driver-hud-main">
                  {/* Visual Route Progress Track */}
                  <div className="hud-visual-track-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '20px 0', gap: '15px' }}>
                    <div className="hud-tower-endpoint past" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '70px', textAlign: 'center' }}>
                      <div className="tower-glow-dot" style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: 'var(--secondary)', boxShadow: '0 0 8px var(--secondary)', marginBottom: '6px' }}></div>
                      <span className="tower-label" style={{ fontSize: '16px', fontWeight: '800', color: 'var(--text-primary)' }}>{relativeInspectionStatus.pastNode.name}</span>
                      <span className="tower-sublabel" style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>LAST PASSED</span>
                    </div>

                    <div className="hud-progress-line-wrapper" style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <div className="hud-progress-line-track" style={{ width: '100%', height: '6px', backgroundColor: 'var(--text-muted)', opacity: 0.3, borderRadius: '3px', position: 'relative', margin: '10px 0' }}>
                        <div className="hud-progress-line-fill" style={{ width: `${relativeInspectionStatus.progressOnSpan}%`, height: '100%', background: 'linear-gradient(90deg, var(--secondary), var(--primary))', borderRadius: '3px', transition: 'width 0.3s' }}></div>
                        <div className="hud-progress-line-vehicle" style={{ 
                          position: 'absolute', 
                          left: `${relativeInspectionStatus.progressOnSpan}%`, 
                          top: '50%', 
                          transform: 'translate(-50%, -50%)',
                          backgroundColor: 'var(--bg-base)',
                          border: '2px solid var(--primary)',
                          borderRadius: '50%',
                          width: '24px',
                          height: '24px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 0 10px var(--primary-glow)',
                          transition: 'left 0.3s'
                        }}>
                          <Navigation size={12} style={{ transform: 'rotate(90deg)', color: 'var(--primary)', fill: 'var(--primary)' }} />
                        </div>
                      </div>
                      <div className="hud-span-percentage" style={{ fontSize: '11px', color: 'var(--primary)', fontWeight: '600', letterSpacing: '0.05em' }}>
                        {relativeInspectionStatus.progressOnSpan}% SPAN PROGRESS
                      </div>
                    </div>

                    <div className="hud-tower-endpoint next" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '70px', textAlign: 'center' }}>
                      <div className="tower-glow-dot active" style={{ width: '12px', height: '12px', borderRadius: '50%', backgroundColor: 'var(--primary)', boxShadow: '0 0 12px var(--primary)', marginBottom: '6px', animation: 'pulse 1.5s infinite' }}></div>
                      <span className="tower-label" style={{ fontSize: '16px', fontWeight: '800', color: 'var(--text-primary)' }}>{relativeInspectionStatus.nextNode.name}</span>
                      <span className="tower-sublabel" style={{ fontSize: '9px', color: 'var(--text-muted)', textTransform: 'uppercase' }}>UPCOMING</span>
                    </div>
                  </div>

                  {/* Metrics Grid */}
                  <div className="hud-metrics-row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '16px' }}>
                    <div className="hud-metric-card past" style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderLeft: '3px solid var(--secondary)', padding: '10px 12px', borderRadius: '8px' }}>
                      <div className="metric-title" style={{ fontSize: '9px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>DISTANCE BEHIND</div>
                      <div className="metric-value" style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)', margin: '2px 0' }}>{relativeInspectionStatus.distanceToPast} m</div>
                      <div className="metric-info" style={{ fontSize: '9px', color: 'var(--text-muted)' }}>{relativeInspectionStatus.pastNode.insulatorType || 'Suspension'} ({relativeInspectionStatus.pastNode.insulatorsCount || 0} units)</div>
                    </div>

                    <div className="hud-metric-card next" style={{ background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-color)', borderLeft: '3px solid var(--primary)', padding: '10px 12px', borderRadius: '8px' }}>
                      <div className="metric-title" style={{ fontSize: '9px', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>DISTANCE AHEAD</div>
                      <div className="metric-value" style={{ fontSize: '18px', fontWeight: '700', color: 'var(--text-primary)', margin: '2px 0' }}>{relativeInspectionStatus.distanceToNext} m</div>
                      <div className="metric-info" style={{ fontSize: '9px', color: 'var(--text-muted)' }}>{relativeInspectionStatus.nextNode.insulatorType || 'Suspension'} ({relativeInspectionStatus.nextNode.insulatorsCount || 0} units)</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '24px', color: 'var(--text-muted)', fontSize: '12px' }}>
                  🛰️ No active position data. Please switch to Map Click Mock and select a coordinate or enable GPS.
                </div>
              )}
            </div>

            {/* Map and Control Dashboard grid below the HUD */}
            <div className="inspection-grid-layout">
              {/* Map Card */}
              {activeVehiclePos && (
                <div className="card inspection-map-card" style={{ padding: 0, overflow: 'hidden', position: 'relative' }}>
                  <MapContainer bounds={allOhtlCoords} scrollWheelZoom={false} style={{ height: '100%', width: '100%' }}>
                    <TileLayer
                      attribution={getTileAttribution()}
                      url={getTileUrl()}
                    />
                    <MapRecenter center={activeVehiclePos} />
                    <InitialBoundsFitter bounds={allOhtlCoords} />
                    
                    {/* Map click listener inside Map Container */}
                    {gpsMode === 'mock' && (
                      <MapClickHandler onMapClick={(latlng) => {
                        setMockGpsPosition({ lat: latlng.lat, lng: latlng.lng });
                      }} />
                    )}

                    {/* Draw spans */}
                    {spans.map(span => {
                      const fromT = towers.find(t => t.id === span.from);
                      const toT = towers.find(t => t.id === span.to);
                      if (!fromT || !toT) return null;
                      return (
                        <Polyline key={span.id} positions={[[fromT.lat, fromT.lng], [toT.lat, toT.lng]]} color="#2c3e50" weight={2} />
                      );
                    })}

                    {/* Draw deviation line when away from transmission line */}
                    {relativeInspectionStatus && relativeInspectionStatus.distanceToLine > 10 && relativeInspectionStatus.closestProjPoint && (
                      <Polyline 
                        positions={[
                          [activeVehiclePos.lat, activeVehiclePos.lng], 
                          [relativeInspectionStatus.closestProjPoint.lat, relativeInspectionStatus.closestProjPoint.lng]
                        ]} 
                        color="#ff5252" 
                        dashArray="5, 10" 
                        weight={1.5} 
                      />
                    )}

                    {/* Draw safety radius bubble around car */}
                    <Circle 
                      center={[activeVehiclePos.lat, activeVehiclePos.lng]} 
                      radius={geofenceRadius} 
                      pathOptions={{ color: '#ffb142', fillColor: '#ffb142', fillOpacity: 0.15, weight: 1.5 }}
                    />

                    {/* Draw Tower Targets */}
                    {towers.map(t => (
                      <Marker key={t.id} position={[t.lat, t.lng]} icon={towerIcon(t.insulatorType)}>
                        <Popup>
                          <strong>{t.name}</strong><br/>
                          Model: {t.model || '-'}<br/>
                          Insulator: {t.insulatorType || '-'}{t.insulatorsCount ? ` (${t.insulatorsCount} units)` : ''}<br/>
                          Height: {t.height}m
                        </Popup>
                      </Marker>
                    ))}

                    {/* Vehicle Location Marker */}
                    <Marker position={[activeVehiclePos.lat, activeVehiclePos.lng]} icon={carIcon}>
                      <Popup>
                        <strong>Inspector Vehicle</strong><br/>
                        Mode: {gpsMode === 'real' ? 'Real-Time GPS' : 'Map Click Mock'}<br/>
                        Speed: {gpsMode === 'real' ? (gpsSpeed || 0) : simSpeed} km/h<br/>
                        Geofence: {geofenceRadius}m
                      </Popup>
                    </Marker>

                    {/* Where Am I Button */}
                    <WhereAmIButton setExternalMarker={setUserGpsLocation} />

                    {/* Reset View Button */}
                    <ResetViewButton bounds={allOhtlCoords} defaultCenter={activeVehiclePos ? [activeVehiclePos.lat, activeVehiclePos.lng] : [31.0850, 29.8000]} defaultZoom={14} />

                    {/* User GPS location marker */}
                    {userGpsLocation && (
                      <Marker position={[userGpsLocation.lat, userGpsLocation.lng]} icon={userGpsIcon}>
                        <Popup>
                          <strong>Your Current Location</strong>
                        </Popup>
                      </Marker>
                    )}
                  </MapContainer>
                </div>
              )}

              {/* Controls Card */}
              <div className="card inspection-controls-card">
                <div className="card-title" style={{ justifyContent: 'space-between', display: 'flex', alignItems: 'center', margin: 0, marginBottom: '14px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Navigation /> Driving Controls</span>
                  <button className="btn-icon" onClick={() => setSpeechEnabled(!speechEnabled)}>
                    {speechEnabled ? <Volume2 size={18} /> : <VolumeX size={18} style={{ color: 'var(--accent)' }} />}
                  </button>
                </div>

                {/* Segmented control for GPS mode */}
                <div className="gps-mode-tabs" style={{ display: 'flex', gap: '8px', marginBottom: '16px', background: 'rgba(255, 255, 255, 0.05)', padding: '4px', borderRadius: '8px', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
                  <button 
                    className="gps-tab-btn" 
                    onClick={() => { setGpsMode('real'); }}
                    style={{ flex: 1, padding: '8px', fontSize: '12px', borderRadius: '6px', background: gpsMode === 'real' ? 'var(--primary)' : 'transparent', color: gpsMode === 'real' ? '#000' : 'var(--text-secondary)', fontWeight: gpsMode === 'real' ? '600' : 'normal', border: 'none', cursor: 'pointer', transition: 'all 0.2s' }}
                  >
                    Real GPS Tracking
                  </button>
                  <button 
                    className="gps-tab-btn" 
                    onClick={() => { 
                      setGpsMode('mock'); 
                      if (!mockGpsPosition && simulationRoute[0]) {
                        setMockGpsPosition({ lat: simulationRoute[0].lat, lng: simulationRoute[0].lng });
                      } 
                    }}
                    style={{ flex: 1, padding: '8px', fontSize: '12px', borderRadius: '6px', background: gpsMode === 'mock' ? 'var(--primary)' : 'transparent', color: gpsMode === 'mock' ? '#000' : 'var(--text-secondary)', fontWeight: gpsMode === 'mock' ? '600' : 'normal', border: 'none', cursor: 'pointer', transition: 'all 0.2s' }}
                  >
                    Map Click Mock
                  </button>
                </div>

                <div className="hud-container">
                  <div className="inspection-controls-inner" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', gap: '15px', marginBottom: '12px' }}>
                    <div className="speedometer" style={{ padding: 0 }}>
                      <div className="speed-dial" style={{ width: '90px', height: '90px' }}>
                        <span className="speed-num" style={{ fontSize: '28px' }}>{gpsMode === 'real' ? (gpsSpeed || 0) : simSpeed}</span>
                        <span className="speed-unit" style={{ fontSize: '9px' }}>KM/H</span>
                      </div>
                    </div>
                    
                    <div style={{ flex: 1 }}>
                      <div className="bubble-indicator" style={{ marginBottom: '8px', padding: '6px 10px' }}>
                        <span>Safety Geofence:</span>
                        <span className="bubble-size">{geofenceRadius}m</span>
                      </div>
                      
                      <div style={{ fontSize: '11px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                        {gpsMode === 'real' ? (
                          <span>📡 Connected to browser sensor API. Drive physically to update telemetry.</span>
                        ) : (
                          <span>🎯 Mock mode active. Adjust speed below or click anywhere on the map to change position.</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {gpsMode === 'real' && gpsError && (
                    <div style={{ background: 'rgba(255, 82, 82, 0.1)', border: '1px solid rgba(255, 82, 82, 0.3)', padding: '10px', borderRadius: '8px', fontSize: '12px', color: 'var(--accent)', marginBottom: '14px', textAlign: 'center' }}>
                      <strong>GPS Location Error:</strong> {gpsError}
                    </div>
                  )}

                  {gpsMode === 'mock' && (
                    <div className="form-group" style={{ marginBottom: 0 }}>
                      <label>Adjust Driving Speed</label>
                      <input 
                        type="range" 
                        min="10" 
                        max="100" 
                        value={simSpeed} 
                        onChange={e => setSimSpeed(parseInt(e.target.value))}
                        style={{ width: '100%', accentColor: 'var(--primary)' }}
                      />
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        <span>10 km/h</span>
                        <span>100 km/h</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TABS 4: HEATMAP ANALYSIS */}
        {activeTab === 'heatmap' && (
          <div className="tab-pane hotspots-layout animate-fade">
            <div className={`card ${isHotspotMapExpanded ? 'expanded-map-card' : ''}`}>
              <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div className="card-title" style={{ margin: 0 }}><ShieldAlert /> Historical Fault Vulnerability Zones</div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <select 
                    className="form-select" 
                    style={{ padding: '4px 8px', fontSize: '11px', width: 'auto', margin: 0 }}
                    value={mapView}
                    onChange={e => setMapView(e.target.value)}
                  >
                    <option value="dark">Dark Theme</option>
                    <option value="streets">Streets Map</option>
                    <option value="satellite">Satellite View</option>
                  </select>
                  <button 
                    className="sub-tab-btn" 
                    style={{ padding: '4px 8px', margin: 0, display: 'flex', alignItems: 'center', gap: '4px', border: '1px solid var(--border-color)' }}
                    onClick={() => setIsHotspotMapExpanded(!isHotspotMapExpanded)}
                  >
                    {isHotspotMapExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                    {isHotspotMapExpanded ? 'Restore' : 'Expand'}
                  </button>
                </div>
              </div>
              {!isHotspotMapExpanded && (
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                  Overlaying past fault density markers highlights environmental risk corridors (e.g. coastal humidity, industrial pollution belts).
                </p>
              )}

              <MapContainer bounds={hotspotBounds} scrollWheelZoom={false}>
                <TileLayer
                  attribution={getTileAttribution()}
                  url={getTileUrl()}
                />
                <MapResizer isExpanded={isHotspotMapExpanded} />
                <InitialBoundsFitter bounds={hotspotBounds} />

                {/* Plot the ring network */}
                {spans.map(span => {
                  const fromT = towers.find(t => t.id === span.from);
                  const toT = towers.find(t => t.id === span.to);
                  if (!fromT || !toT) return null;
                  return (
                    <Polyline key={span.id} positions={[[fromT.lat, fromT.lng], [toT.lat, toT.lng]]} color="#1b2a47" weight={3} />
                  );
                })}

                {/* Plot Substations */}
                {Object.values(SUBSTATIONS).map(sub => (
                  <Marker key={sub.id} position={[sub.lat, sub.lng]} icon={substationIcon} />
                ))}

                {/* Draw Heatmap circles around fault hotspots */}
                {faultLogs.map(log => {
                  const tower = towers.find(t => t.id === log.towerId);
                  if (!tower) return null;
                  return (
                    <Circle
                      key={log.id}
                      center={[tower.lat, tower.lng]}
                      radius={1200} // represent high exposure radius
                      pathOptions={{
                        color: 'rgba(245, 59, 87, 0.4)',
                        fillColor: '#f53b57',
                        fillOpacity: 0.25,
                        weight: 1
                      }}
                    >
                      <Popup>
                        <strong>Fault Log: {log.id}</strong><br/>
                        Tower: {log.towerId}<br/>
                        Type: {log.type}<br/>
                        Cause: {log.environment}<br/>
                        Date: {new Date(log.timestamp).toLocaleDateString()}
                      </Popup>
                    </Circle>
                  );
                })}

                {/* Where Am I Button */}
                <WhereAmIButton setExternalMarker={setUserGpsLocation} />

                {/* Reset View Button */}
                <ResetViewButton bounds={hotspotBounds} defaultCenter={[31.0850, 29.8000]} defaultZoom={12} />

                {/* User GPS location marker */}
                {userGpsLocation && (
                  <Marker position={[userGpsLocation.lat, userGpsLocation.lng]} icon={userGpsIcon}>
                    <Popup>
                      <strong>Your Current Location</strong>
                    </Popup>
                  </Marker>
                )}
              </MapContainer>
            </div>

            {/* Historical Fault Records Table */}
            <div className="card" style={{ gridColumn: 'span 2' }}>
              <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0, marginBottom: '14px' }}>
                <ShieldAlert /> Historical Fault Records
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '14px' }}>
                A list of historically logged faults and environmental stressors on the Ring network.
              </p>
              <div className="table-wrapper" style={{ maxHeight: '300px' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Fault ID</th>
                      <th>Line ID</th>
                      <th>Type</th>
                      <th>Nearest Tower</th>
                      <th>Nearest Span</th>
                      <th>Environmental Cause</th>
                      <th>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {faultLogs.map(log => (
                      <tr key={log.id}>
                        <td><strong style={{ color: 'var(--primary)' }}>{log.id}</strong></td>
                        <td>{log.lineId}</td>
                        <td>{log.type}</td>
                        <td>{log.towerId}</td>
                        <td>{log.spanId || '-'}</td>
                        <td>{log.environment}</td>
                        <td>{new Date(log.timestamp).toLocaleDateString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-title">Environmental Risk Breakdown</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span>Industrial Dust Pollution (Zone T20-T30)</span>
                  <span style={{ color: 'var(--warning)', fontWeight: '600' }}>
                    {risks.industrial >= 75 ? 'High Risk' : risks.industrial >= 35 ? 'Moderate Risk' : 'Low Risk'} ({risks.industrial}%)
                  </span>
                </div>
                <div className="meter-track">
                  <div className="meter-fill" style={{ width: `${Math.max(5, risks.industrial)}%`, backgroundColor: 'var(--warning)' }}></div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span>Salt / Sea Spray (Coastal End T1-T5)</span>
                  <span style={{ color: 'var(--success)', fontWeight: '600' }}>
                    {risks.salt >= 75 ? 'High Risk' : risks.salt >= 35 ? 'Moderate Risk' : 'Low Risk'} ({risks.salt}%)
                  </span>
                </div>
                <div className="meter-track">
                  <div className="meter-fill" style={{ width: `${Math.max(5, risks.salt)}%`, backgroundColor: 'var(--success)' }}></div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                  <span>Migratory Bird Nesting Corridor (Zone T8-T15)</span>
                  <span style={{ color: 'var(--accent)', fontWeight: '600' }}>
                    {risks.birds >= 70 ? 'Critical Threat' : risks.birds >= 35 ? 'Moderate Risk' : 'Low Risk'} ({risks.birds}%)
                  </span>
                </div>
                <div className="meter-track">
                  <div className="meter-fill" style={{ width: `${Math.max(5, risks.birds)}%`, backgroundColor: 'var(--accent)' }}></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TABS 5: DATABASE CRUD & EXCEL IMPORT */}
        {activeTab === 'database' && (
          <div className="tab-pane database-layout animate-fade">
            <div className="card">
              <div className="card-title">
                <Database /> Database Management
              </div>
              
              {/* Excel / CSV Drag & Drop Uploader Component */}
              <div className="form-group">
                <label>Import Excel Database (Towers/Spans/Cables/Logs)</label>
                <div className="upload-zone" onClick={() => document.getElementById('excel-file-input').click()}>
                  <Upload size={32} className="upload-icon" />
                  <div className="upload-title">Click to upload Excel workbook (.xlsx)</div>
                  <div className="upload-sub">Accepts sheets named "Towers", "Spans", "Cables", "Logs"</div>
                  <input 
                    type="file" 
                    id="excel-file-input" 
                    style={{ display: 'none' }} 
                    accept=".xlsx"
                    onChange={handleExcelUpload} 
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                <button className="sub-tab-btn" style={{ border: '1px solid var(--border-color)', display: 'flex', gap: '6px', justifyContent: 'center' }} onClick={exportTemplate}>
                  <Download size={14} /> Download Workbook
                </button>
                <button className="sub-tab-btn" style={{ border: '1px solid rgba(245, 59, 87, 0.3)', color: 'var(--accent)', display: 'flex', gap: '6px', justifyContent: 'center' }} onClick={handleResetDb}>
                  <Undo size={14} /> Restore Default
                </button>
              </div>
            </div>

            {/* Asset Table Selection */}
            <div className="tab-selector">
              <button className={`sub-tab-btn ${dbSubTab === 'towers' ? 'active' : ''}`} onClick={() => { setDbSubTab('towers'); setShowAddForm(false); }}>Towers</button>
              <button className={`sub-tab-btn ${dbSubTab === 'spans' ? 'active' : ''}`} onClick={() => { setDbSubTab('spans'); setShowAddForm(false); }}>Spans</button>
              <button className={`sub-tab-btn ${dbSubTab === 'cables' ? 'active' : ''}`} onClick={() => { setDbSubTab('cables'); setShowAddForm(false); }}>Cables</button>
              <button className={`sub-tab-btn ${dbSubTab === 'logs' ? 'active' : ''}`} onClick={() => { setDbSubTab('logs'); setShowAddForm(false); }}>Fault Logs</button>
              <button className={`sub-tab-btn ${dbSubTab === 'cloud' ? 'active' : ''}`} onClick={() => { setDbSubTab('cloud'); setShowAddForm(false); }}>☁️ Cloud Sync</button>
            </div>

            {dbSubTab !== 'cloud' ? (
              <div className="card" style={{ padding: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '14px', fontWeight: '600', textTransform: 'capitalize' }}>
                  {dbSubTab} Registry ({
                    dbSubTab === 'towers' ? towers.length :
                    dbSubTab === 'spans' ? spans.length :
                    dbSubTab === 'cables' ? cables.length :
                    faultLogs.length
                  })
                </span>
                <button className="btn-primary" style={{ width: 'auto', padding: '6px 12px', fontSize: '12px', borderRadius: '8px' }} onClick={() => setShowAddForm(!showAddForm)}>
                  <Plus size={14} /> Add New
                </button>
              </div>

              {/* Dynamic Add Row Panel */}
              {showAddForm && (
                <div style={{ 
                  background: 'var(--bg-surface-elevated)', 
                  padding: '12px', 
                  borderRadius: '10px', 
                  marginBottom: '14px',
                  border: '1px solid rgba(0, 242, 254, 0.2)'
                }}>
                  <div style={{ fontWeight: '600', fontSize: '13px', marginBottom: '10px' }}>Register New Asset Row</div>
                  
                  {dbSubTab === 'towers' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="ID (e.g. T57)" value={newRowFormData.id || ''} onChange={e => setNewRowFormData({...newRowFormData, id: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Tower Sequence Number" value={newRowFormData.num || ''} onChange={e => setNewRowFormData({...newRowFormData, num: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Name (e.g. Tower 57)" value={newRowFormData.name || ''} onChange={e => setNewRowFormData({...newRowFormData, name: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Model (e.g. S+0)" value={newRowFormData.model || ''} onChange={e => setNewRowFormData({...newRowFormData, model: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Height (meters)" value={newRowFormData.height || ''} onChange={e => setNewRowFormData({...newRowFormData, height: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Insulator Type (e.g. Tension)" value={newRowFormData.insulatorType || ''} onChange={e => setNewRowFormData({...newRowFormData, insulatorType: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Number of Insulators" value={newRowFormData.insulatorsCount || ''} onChange={e => setNewRowFormData({...newRowFormData, insulatorsCount: parseInt(e.target.value) || 0})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Latitude" value={newRowFormData.lat || ''} onChange={e => setNewRowFormData({...newRowFormData, lat: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Longitude" value={newRowFormData.lng || ''} onChange={e => setNewRowFormData({...newRowFormData, lng: e.target.value})} />
                      <select className="form-select" style={{ padding: '8px' }} value={newRowFormData.lineId || ''} onChange={e => setNewRowFormData({...newRowFormData, lineId: e.target.value})}>
                        <option value="">Select Line</option>
                        <option value="Line 1">Line 1</option>
                        <option value="Line 2">Line 2</option>
                        <option value="Line 3">Line 3</option>
                      </select>
                    </div>
                  )}

                  {dbSubTab === 'spans' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <select className="form-select" style={{ padding: '8px' }} value={newRowFormData.lineId || ''} onChange={e => setNewRowFormData({...newRowFormData, lineId: e.target.value})}>
                        <option value="">Select Line</option>
                        <option value="Line 1">Line 1</option>
                        <option value="Line 2">Line 2</option>
                        <option value="Line 3">Line 3</option>
                      </select>
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="From Tower ID (e.g. T1)" value={newRowFormData.from || ''} onChange={e => setNewRowFormData({...newRowFormData, from: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="To Tower ID (e.g. T2)" value={newRowFormData.to || ''} onChange={e => setNewRowFormData({...newRowFormData, to: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Span Distance (meters)" value={newRowFormData.length || ''} onChange={e => setNewRowFormData({...newRowFormData, length: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Conductor Code/Spec" value={newRowFormData.conductor || ''} onChange={e => setNewRowFormData({...newRowFormData, conductor: e.target.value})} />
                    </div>
                  )}

                  {dbSubTab === 'cables' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <select className="form-select" style={{ padding: '8px' }} value={newRowFormData.lineId || ''} onChange={e => setNewRowFormData({...newRowFormData, lineId: e.target.value})}>
                        <option value="">Select Line</option>
                        <option value="Line 1">Line 1</option>
                        <option value="Line 2">Line 2</option>
                        <option value="Line 3">Line 3</option>
                      </select>
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Cable Code (e.g. C1_START)" value={newRowFormData.id || ''} onChange={e => setNewRowFormData({...newRowFormData, id: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Name Description" value={newRowFormData.name || ''} onChange={e => setNewRowFormData({...newRowFormData, name: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="From Location" value={newRowFormData.from || ''} onChange={e => setNewRowFormData({...newRowFormData, from: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="To Location" value={newRowFormData.to || ''} onChange={e => setNewRowFormData({...newRowFormData, to: e.target.value})} />
                      <input type="number" className="form-input" style={{ padding: '8px' }} placeholder="Length (meters)" value={newRowFormData.length || ''} onChange={e => setNewRowFormData({...newRowFormData, length: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Cable Core Spec" value={newRowFormData.type || ''} onChange={e => setNewRowFormData({...newRowFormData, type: e.target.value})} />
                    </div>
                  )}

                  {dbSubTab === 'logs' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Fault Code (e.g. FL006)" value={newRowFormData.id || ''} onChange={e => setNewRowFormData({...newRowFormData, id: e.target.value})} />
                      <select className="form-select" style={{ padding: '8px' }} value={newRowFormData.lineId || ''} onChange={e => setNewRowFormData({...newRowFormData, lineId: e.target.value})}>
                        <option value="">Select Line</option>
                        <option value="Line 1">Line 1</option>
                        <option value="Line 2">Line 2</option>
                        <option value="Line 3">Line 3</option>
                      </select>
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Fault Type (e.g. Double Line to Ground)" value={newRowFormData.type || ''} onChange={e => setNewRowFormData({...newRowFormData, type: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Nearest Tower ID" value={newRowFormData.towerId || ''} onChange={e => setNewRowFormData({...newRowFormData, towerId: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Nearest Span ID" value={newRowFormData.spanId || ''} onChange={e => setNewRowFormData({...newRowFormData, spanId: e.target.value})} />
                      <input type="text" className="form-input" style={{ padding: '8px' }} placeholder="Environmental Factor" value={newRowFormData.environment || ''} onChange={e => setNewRowFormData({...newRowFormData, environment: e.target.value})} />
                      <textarea className="form-input" style={{ padding: '8px', minHeight: '50px' }} placeholder="Notes / Repair details" value={newRowFormData.notes || ''} onChange={e => setNewRowFormData({...newRowFormData, notes: e.target.value})}></textarea>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                    <button className="sub-tab-btn active" style={{ padding: '6px' }} onClick={handleAddRow}>Save Registry</button>
                    <button className="sub-tab-btn" style={{ padding: '6px', border: '1px solid var(--border-color)' }} onClick={() => setShowAddForm(false)}>Cancel</button>
                  </div>
                </div>
              )}

              {/* Data Table */}
              <div className="table-wrapper">
                {dbSubTab === 'towers' && (
                  <table>
                    <thead>
                      <tr>
                        <th>Tower #</th>
                        <th>Model</th>
                        <th>Height</th>
                        <th>Insulator Type</th>
                        <th>Count</th>
                        <th>Line</th>
                        <th>GPS Latitude</th>
                        <th>GPS Longitude</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {towers.map(item => (
                        <tr key={item.id}>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '60px' }} value={editFormData.name} onChange={e => handleEditChange(e, 'name')} />
                            ) : item.name}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '100px' }} value={editFormData.model} onChange={e => handleEditChange(e, 'model')} />
                            ) : item.model || item.type}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '50px' }} value={editFormData.height} onChange={e => handleEditChange(e, 'height')} />
                            ) : `${item.height}m`}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '85px' }} value={editFormData.insulatorType} onChange={e => handleEditChange(e, 'insulatorType')} />
                            ) : item.insulatorType || '-'}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '50px' }} value={editFormData.insulatorsCount} onChange={e => handleEditChange(e, 'insulatorsCount')} />
                            ) : item.insulatorsCount || 0}
                          </td>
                          <td>{item.circuits ? item.circuits.join(' & ') : item.lineId}</td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '80px' }} step="0.0001" value={editFormData.lat} onChange={e => handleEditChange(e, 'lat')} />
                            ) : item.lat.toFixed(5)}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '80px' }} step="0.0001" value={editFormData.lng} onChange={e => handleEditChange(e, 'lng')} />
                            ) : item.lng.toFixed(5)}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <button className="btn-icon" onClick={handleSaveEdit}><Check size={14} /></button>
                            ) : (
                              <button className="btn-icon" onClick={() => handleEditClick(item)}><Edit3 size={14}/></button>
                            )}
                            <button className="btn-icon danger" onClick={() => handleDeleteRow(item.id)}><Trash2 size={14}/></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {dbSubTab === 'spans' && (
                  <table>
                    <thead>
                      <tr>
                        <th>Span ID</th>
                        <th>Line</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Length</th>
                        <th>Conductor</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spans.map(item => (
                        <tr key={item.id}>
                          <td>{item.id}</td>
                          <td>{item.lineId || 'Shared'}</td>
                          <td>{item.from}</td>
                          <td>{item.to}</td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '60px' }} value={editFormData.length} onChange={e => handleEditChange(e, 'length')} />
                            ) : `${item.length}m`}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '100px' }} value={editFormData.conductor} onChange={e => handleEditChange(e, 'conductor')} />
                            ) : item.conductor}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <button className="btn-icon" onClick={handleSaveEdit}><Check size={14} /></button>
                            ) : (
                              <button className="btn-icon" onClick={() => handleEditClick(item)}><Edit3 size={14}/></button>
                            )}
                            <button className="btn-icon danger" onClick={() => handleDeleteRow(item.id)}><Trash2 size={14}/></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {dbSubTab === 'cables' && (
                  <table>
                    <thead>
                      <tr>
                        <th>Cable ID</th>
                        <th>Name</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Length</th>
                        <th>Type</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cables.map(item => (
                        <tr key={item.id}>
                          <td>{item.id}</td>
                          <td>{item.name}</td>
                          <td>{item.from}</td>
                          <td>{item.to}</td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="number" style={{ width: '60px' }} value={editFormData.length} onChange={e => handleEditChange(e, 'length')} />
                            ) : `${item.length}m`}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '100px' }} value={editFormData.type} onChange={e => handleEditChange(e, 'type')} />
                            ) : item.type}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <button className="btn-icon" onClick={handleSaveEdit}><Check size={14} /></button>
                            ) : (
                              <button className="btn-icon" onClick={() => handleEditClick(item)}><Edit3 size={14}/></button>
                            )}
                            <button className="btn-icon danger" onClick={() => handleDeleteRow(item.id)}><Trash2 size={14}/></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {dbSubTab === 'logs' && (
                  <table>
                    <thead>
                      <tr>
                        <th>Fault Code</th>
                        <th>Type</th>
                        <th>Tower</th>
                        <th>Environment</th>
                        <th>Timestamp</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {faultLogs.map(item => (
                        <tr key={item.id}>
                          <td>{item.id}</td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '100px' }} value={editFormData.type} onChange={e => handleEditChange(e, 'type')} />
                            ) : item.type}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '50px' }} value={editFormData.towerId} onChange={e => handleEditChange(e, 'towerId')} />
                            ) : item.towerId}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <input type="text" style={{ width: '100px' }} value={editFormData.environment} onChange={e => handleEditChange(e, 'environment')} />
                            ) : item.environment}
                          </td>
                          <td style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                            {new Date(item.timestamp).toLocaleDateString()}
                          </td>
                          <td>
                            {editRowId === item.id ? (
                              <button className="btn-icon" onClick={handleSaveEdit}><Check size={14} /></button>
                            ) : (
                              <button className="btn-icon" onClick={() => handleEditClick(item)}><Edit3 size={14}/></button>
                            )}
                            <button className="btn-icon danger" onClick={() => handleDeleteRow(item.id)}><Trash2 size={14}/></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              </div>
            ) : (
              <div className="card" style={{ padding: '18px' }}>
                <div className="card-title" style={{ marginBottom: '12px' }}>
                  ☁️ Global Cloud Sync (No Setup Required)
                </div>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '16px', lineHeight: '1.4' }}>
                  Your inspection registry is automatically synchronized with a free, public global database. Any user with the app link shares this exact same registry.
                </p>

                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px solid var(--border-color)',
                  padding: '12px',
                  borderRadius: '8px',
                  marginBottom: '18px'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>Status:</div>
                  <span style={{ 
                    fontSize: '11px',
                    padding: '3px 8px',
                    borderRadius: '12px',
                    fontWeight: '600',
                    border: '1px solid',
                    textTransform: 'uppercase',
                    color: syncStatus === 'connected' ? 'var(--success)' : (syncStatus === 'syncing' || syncStatus === 'connecting') ? 'var(--warning)' : 'var(--accent)',
                    background: syncStatus === 'connected' ? 'rgba(5, 196, 107, 0.15)' : (syncStatus === 'syncing' || syncStatus === 'connecting') ? 'rgba(255, 177, 66, 0.15)' : 'rgba(245, 59, 87, 0.15)',
                    borderColor: syncStatus === 'connected' ? 'rgba(5, 196, 107, 0.3)' : (syncStatus === 'syncing' || syncStatus === 'connecting') ? 'rgba(255, 177, 66, 0.3)' : 'rgba(245, 59, 87, 0.3)'
                  }}>
                    {syncStatus === 'connected' ? '● Connected to Global Cloud' : syncStatus === 'syncing' ? '⚡ Synchronizing...' : syncStatus === 'connecting' ? '⚡ Connecting...' : '▲ Connection Error'}
                  </span>
                </div>

                {syncError && (
                  <div style={{
                    background: 'rgba(245, 59, 87, 0.08)',
                    border: '1px solid rgba(245, 59, 87, 0.2)',
                    color: 'var(--accent)',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    fontSize: '12px',
                    marginBottom: '16px',
                    lineHeight: '1.4'
                  }}>
                    <strong>Sync Error:</strong> {syncError}
                  </div>
                )}

                <div style={{
                  marginTop: '10px',
                  paddingTop: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Sync Operations
                  </div>
                  <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                    <button 
                      className="btn-primary" 
                      style={{ flex: 1, padding: '10px', fontSize: '13px', borderRadius: '8px', minWidth: '140px', background: 'linear-gradient(135deg, var(--secondary), var(--primary))' }}
                      onClick={uploadToCloud}
                      disabled={syncStatus === 'syncing'}
                    >
                      <Upload size={16} /> Backup/Upload Data
                    </button>
                    <button 
                      className="btn-secondary" 
                      style={{ flex: 1, padding: '10px', fontSize: '13px', borderRadius: '8px', minWidth: '140px' }}
                      onClick={downloadFromCloud}
                      disabled={syncStatus === 'syncing'}
                    >
                      <Download size={16} /> Restore/Download Data
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TABS 6: ABOUT ME (SITE METADATA) */}
        {activeTab === 'about' && <AboutTab />}

      </main>
      </div> {/* app-main-wrapper */}
    </div>
  );
}
