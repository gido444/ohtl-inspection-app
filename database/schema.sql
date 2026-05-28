-- =====================================================================
-- 66kV Overhead Transmission Line (OHTL) Ring Network Database Schema DDL
-- Supported Targets: 
--  1. Central Enterprise: PostgreSQL 15+ with PostGIS 3+ Extension
--  2. Local Mobile Client: SQLite 3.35+ with SpatiaLite 5+ Extension
-- =====================================================================

-- Enable Spatial/GIS Extensions (PostgreSQL only - ignored in SQLite)
-- CREATE EXTENSION IF NOT EXISTS postgis;

-- -----------------------------------------------------
-- 1. SUBSTATIONS TABLE
-- Represents the nodes (generation & client) in the ring
-- -----------------------------------------------------
CREATE TABLE substations (
    station_id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    type VARCHAR(50) NOT NULL, -- 'Generation', 'Client A', 'Client B', etc.
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    -- PostgreSQL Geocoding point: SRID 4326 (WGS 84)
    geom_loc GEOMETRY(Point, 4326),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Constraint validation
    CONSTRAINT chk_substation_coords CHECK (
        latitude BETWEEN -90 AND 90 AND 
        longitude BETWEEN -180 AND 180
    )
);

-- -----------------------------------------------------
-- 2. TRANSMISSION LINES TABLE
-- Represents the 3 circuits forming the ring network
-- -----------------------------------------------------
CREATE TABLE lines (
    line_id VARCHAR(50) PRIMARY KEY,
    name VARCHAR(150) NOT NULL UNIQUE,
    voltage_kv NUMERIC(5, 2) NOT NULL DEFAULT 66.00, -- Nominal 66kV
    start_station_id VARCHAR(50) NOT NULL,
    end_station_id VARCHAR(50) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (start_station_id) REFERENCES substations(station_id),
    FOREIGN KEY (end_station_id) REFERENCES substations(station_id),
    CONSTRAINT chk_line_voltage CHECK (voltage_kv > 0)
);

-- -----------------------------------------------------
-- 3. TOWERS REGISTER
-- Physical OHTL towers sequence registry
-- -----------------------------------------------------
CREATE TABLE towers (
    tower_id VARCHAR(50) PRIMARY KEY,
    line_id VARCHAR(50) NOT NULL,
    sequence_num INTEGER NOT NULL,
    name VARCHAR(100) NOT NULL,
    tower_type VARCHAR(50) NOT NULL, -- 'Suspension', 'Tension', 'Dead-end'
    height_meters NUMERIC(5, 2) NOT NULL,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    geom_loc GEOMETRY(Point, 4326),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (line_id) REFERENCES lines(line_id) ON DELETE CASCADE,
    CONSTRAINT chk_tower_type CHECK (tower_type IN ('Suspension', 'Tension', 'Dead-end')),
    CONSTRAINT chk_tower_coords CHECK (
        latitude BETWEEN -90 AND 90 AND 
        longitude BETWEEN -180 AND 180
    ),
    CONSTRAINT chk_tower_height CHECK (height_meters > 0),
    -- Ensure tower sequence numbers are unique per transmission line
    CONSTRAINT uq_line_tower_sequence UNIQUE (line_id, sequence_num)
);

-- -----------------------------------------------------
-- 4. SPANS REGISTER (Overhead segments)
-- Defines conductor segments between adjacent towers
-- -----------------------------------------------------
CREATE TABLE spans (
    span_id VARCHAR(100) PRIMARY KEY,
    line_id VARCHAR(50) NOT NULL,
    from_tower_id VARCHAR(50) NOT NULL,
    to_tower_id VARCHAR(50) NOT NULL,
    horizontal_distance_meters NUMERIC(8, 2) NOT NULL,
    conductor_type VARCHAR(100) NOT NULL, -- e.g. 'ACSR Zebra 400mm²'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (line_id) REFERENCES lines(line_id) ON DELETE CASCADE,
    FOREIGN KEY (from_tower_id) REFERENCES towers(tower_id),
    FOREIGN KEY (to_tower_id) REFERENCES towers(tower_id),
    CONSTRAINT chk_span_distance CHECK (horizontal_distance_meters > 0),
    -- Prevent duplicate spans linking the same towers
    CONSTRAINT uq_span_endpoints UNIQUE (from_tower_id, to_tower_id)
);

-- -----------------------------------------------------
-- 5. UNDERGROUND CABLE SEGMENTS (UG Terminations)
-- Relays terminate in substation entries via cables
-- -----------------------------------------------------
CREATE TABLE cables (
    cable_id VARCHAR(100) PRIMARY KEY,
    line_id VARCHAR(50) NOT NULL,
    name VARCHAR(150) NOT NULL,
    from_location VARCHAR(100) NOT NULL, -- Can refer to substation_id or tower_id
    to_location VARCHAR(100) NOT NULL, -- Can refer to substation_id or tower_id
    length_meters NUMERIC(8, 2) NOT NULL,
    cable_type VARCHAR(100) NOT NULL, -- e.g. 'XLPE Copper 630mm²'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (line_id) REFERENCES lines(line_id) ON DELETE CASCADE,
    CONSTRAINT chk_cable_length CHECK (length_meters > 0)
);

-- -----------------------------------------------------
-- 6. FAULT EVENT LOGS
-- Spatial record of line fault tripping events
-- -----------------------------------------------------
CREATE TABLE fault_logs (
    fault_id VARCHAR(50) PRIMARY KEY,
    timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
    line_id VARCHAR(50) NOT NULL,
    fault_type VARCHAR(100) NOT NULL, -- e.g. 'Single Phase to Ground (A-G)', 'Three Phase'
    nearest_tower_id VARCHAR(50),
    nearest_span_id VARCHAR(100),
    environmental_factors VARCHAR(255), -- 'Pollution', 'Bird nesting', 'Lightning'
    notes TEXT,
    recorded_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (line_id) REFERENCES lines(line_id) ON DELETE CASCADE,
    FOREIGN KEY (nearest_tower_id) REFERENCES towers(tower_id),
    FOREIGN KEY (nearest_span_id) REFERENCES spans(span_id)
);

-- -----------------------------------------------------
-- 7. FIELD INSPECTIONS REGISTER (Local-First Sync)
-- Captures tower maintenance inspections and statuses
-- -----------------------------------------------------
CREATE TABLE inspections (
    inspection_id VARCHAR(100) PRIMARY KEY,
    tower_id VARCHAR(50) NOT NULL,
    inspector_name VARCHAR(150) NOT NULL,
    timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
    condition_rating INTEGER NOT NULL, -- 1 (Critical) to 5 (Excellent)
    defects_found BOOLEAN NOT NULL DEFAULT FALSE,
    defect_details TEXT,
    is_synced BOOLEAN DEFAULT FALSE,
    last_modified TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    FOREIGN KEY (tower_id) REFERENCES towers(tower_id) ON DELETE CASCADE,
    CONSTRAINT chk_condition_rating CHECK (condition_rating BETWEEN 1 AND 5)
);

-- =====================================================================
-- PERFORMANCE OPTIMIZATION INDEXES & SPATIAL INTEGRATION
-- =====================================================================

-- Spatial indices for dynamic geo-querying (PostgreSQL/PostGIS)
CREATE INDEX idx_substations_geom ON substations USING GIST (geom_loc);
CREATE INDEX idx_towers_geom ON towers USING GIST (geom_loc);

-- Indexing sequence ordering of towers for rapid distance calculations
CREATE INDEX idx_towers_sequence ON towers (line_id, sequence_num);
CREATE INDEX idx_spans_endpoints ON spans (from_tower_id, to_tower_id);
CREATE INDEX idx_fault_logs_tower ON fault_logs (nearest_tower_id);

-- -----------------------------------------------------
-- Database Trigger (Postgres): Automatic Geometry Generation
-- -----------------------------------------------------
-- CREATE OR REPLACE FUNCTION generate_geometry_from_coords()
-- RETURNS TRIGGER AS $$
-- BEGIN
--     NEW.geom_loc := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326);
--     RETURN NEW;
-- END;
-- $$ LANGUAGE plpgsql;

-- CREATE TRIGGER trg_towers_geom
-- BEFORE INSERT OR UPDATE ON towers
-- FOR EACH ROW EXECUTE FUNCTION generate_geometry_from_coords();

-- CREATE TRIGGER trg_substations_geom
-- BEFORE INSERT OR UPDATE ON substations
-- FOR EACH ROW EXECUTE FUNCTION generate_geometry_from_coords();
