-- ============================================================
--  AR-CAMPUS_NAVIGATOR  |  SQLite Database Schema
-- ============================================================

-- Table 1: Campus buildings / points of interest
CREATE TABLE IF NOT EXISTS buildings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL UNIQUE,
    short_code  TEXT    NOT NULL UNIQUE,
    description TEXT,
    latitude    REAL    NOT NULL,
    longitude   REAL    NOT NULL,
    category    TEXT    DEFAULT 'building',
    icon        TEXT    DEFAULT 'building',
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Table 2: Walkable paths between locations (graph edges)
CREATE TABLE IF NOT EXISTS paths (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    from_node     TEXT    NOT NULL,
    to_node       TEXT    NOT NULL,
    distance_m    REAL    NOT NULL,
    path_type     TEXT    DEFAULT 'walkway',
    is_accessible INTEGER DEFAULT 1,
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (from_node) REFERENCES buildings(short_code),
    FOREIGN KEY (to_node)   REFERENCES buildings(short_code)
);

-- Table 3: Navigation session logs (analytics)
CREATE TABLE IF NOT EXISTS nav_sessions (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    source       TEXT    NOT NULL,
    destination  TEXT    NOT NULL,
    started_at   DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    total_dist_m REAL,
    user_agent   TEXT
);

-- ============================================================
--  SEED DATA  —  Real GPS coordinates for campus locations
-- ============================================================
DELETE FROM paths;
DELETE FROM buildings;

INSERT INTO buildings (name, short_code, description, latitude, longitude, category, icon) VALUES
('A Block', 'ABLK', 'Academic Block A - Classrooms and Labs',   17.59670, 78.48636, 'building', 'book'),
('B Block', 'BBLK', 'Academic Block B - Lecture Halls',         17.59720, 78.48630, 'building', 'book'),
('C Block', 'CBLK', 'Academic Block C - Faculty Offices',       17.59748, 78.48626, 'building', 'office'),
('D Block', 'DBLK', 'Academic Block D - Labs and Workshops',    17.59628, 78.48712, 'building', 'lab'),
('K Block', 'KBLK', 'Sports Block - Indoor and Outdoor Sports', 17.59629, 78.48752, 'building', 'sports'),
('Canteen', 'CANT', 'Main Student Canteen and Food Court',      17.59597, 78.48703, 'building', 'food');

INSERT INTO paths (from_node, to_node, distance_m, path_type) VALUES
('ABLK', 'BBLK',  56,  'walkway'),
('BBLK', 'CBLK',  31,  'walkway'),
('ABLK', 'CBLK',  87,  'walkway'),
('ABLK', 'DBLK',  95,  'walkway'),
('DBLK', 'KBLK',  40,  'walkway'),
('DBLK', 'CANT', 110,  'walkway'),
('KBLK', 'CANT', 150,  'walkway'),
('BBLK', 'DBLK', 120,  'walkway'),
('CBLK', 'DBLK', 130,  'walkway');
