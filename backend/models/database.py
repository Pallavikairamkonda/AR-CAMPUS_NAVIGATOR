"""
backend/models/database.py
==========================
SQLite database layer.
All database interactions go through these functions.
No heavy ORM needed — keeps the project simple and fast.
"""

import sqlite3
import os

# Database file location (can be overridden with DB_PATH env variable)
DB_PATH = os.environ.get(
    "DB_PATH",
    os.path.join(os.path.dirname(__file__), "..", "..", "database", "campus.db")
)

# Schema file location
SCHEMA_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "database", "schema.sql"
)


def get_connection():
    """Open and return a database connection. Rows behave like dicts."""
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row          # access columns by name
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    """
    Create tables and seed data from schema.sql.
    Safe to call multiple times — uses IF NOT EXISTS.
    """
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with open(SCHEMA_PATH, "r") as f:
        sql = f.read()
    conn = get_connection()
    conn.executescript(sql)
    conn.commit()
    conn.close()
    print(f"[DB] Database ready at: {DB_PATH}")


# ── Buildings ──────────────────────────────────────────────────
def get_all_buildings():
    """Return all campus locations as a list of dicts."""
    conn = get_connection()
    rows = conn.execute("SELECT * FROM buildings ORDER BY name").fetchall()
    conn.close()
    return [dict(r) for r in rows]


def get_building(short_code):
    """Return one building by its short code (e.g. 'ABLK'), or None."""
    conn = get_connection()
    row  = conn.execute(
        "SELECT * FROM buildings WHERE short_code = ?",
        (short_code.upper(),)
    ).fetchone()
    conn.close()
    return dict(row) if row else None


# ── Paths ──────────────────────────────────────────────────────
def get_all_paths():
    """Return all walkable path edges."""
    conn = get_connection()
    rows = conn.execute("SELECT * FROM paths").fetchall()
    conn.close()
    return [dict(r) for r in rows]


# ── Sessions ───────────────────────────────────────────────────
def log_session(source, destination, total_dist, user_agent=""):
    """Record a navigation session for analytics. Returns new session ID."""
    conn = get_connection()
    cur  = conn.execute(
        "INSERT INTO nav_sessions (source, destination, total_dist_m, user_agent) VALUES (?,?,?,?)",
        (source, destination, total_dist, user_agent)
    )
    sid = cur.lastrowid
    conn.commit()
    conn.close()
    return sid


def complete_session(session_id):
    """Mark a session as completed (user arrived)."""
    conn = get_connection()
    conn.execute(
        "UPDATE nav_sessions SET completed_at = CURRENT_TIMESTAMP WHERE id = ?",
        (session_id,)
    )
    conn.commit()
    conn.close()
