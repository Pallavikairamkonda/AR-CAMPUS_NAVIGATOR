"""
backend/routes/navigation.py
=============================
All REST API endpoints for the campus navigator.

Endpoints:
  GET  /api/health               - server health check
  GET  /api/buildings            - list all campus locations
  GET  /api/buildings/<code>     - one building detail
  GET  /api/get-location         - nearest building to GPS coords
  GET  /api/get-route            - shortest path between two buildings
  GET  /api/graph                - full campus graph (nodes + edges)
  POST /api/session/complete     - mark navigation as completed
"""

import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from flask import Blueprint, request, jsonify
from models.database import (
    get_all_buildings, get_building, get_all_paths,
    log_session, complete_session
)
from utils.pathfinding import (
    CampusGraph, dijkstra, astar, haversine_distance
)

nav_bp = Blueprint("nav", __name__)


# ── Build the graph from database ─────────────────────────────
def build_graph():
    """
    Construct a CampusGraph from the current database contents.
    Called fresh per request (lightweight for SQLite).
    """
    g = CampusGraph()

    for b in get_all_buildings():
        g.add_node(b["short_code"], {
            "name":      b["name"],
            "latitude":  b["latitude"],
            "longitude": b["longitude"],
            "category":  b["category"],
            "icon":      b["icon"],
        })

    for p in get_all_paths():
        g.add_edge(p["from_node"], p["to_node"], p["distance_m"])

    return g


# ── GET /api/buildings ─────────────────────────────────────────
@nav_bp.route("/buildings", methods=["GET"])
def list_buildings():
    """Return all campus locations. Optional filter: ?category=building"""
    buildings = get_all_buildings()
    category  = request.args.get("category")
    if category:
        buildings = [b for b in buildings if b["category"] == category]
    return jsonify({"status": "ok", "count": len(buildings), "data": buildings})


# ── GET /api/buildings/<code> ──────────────────────────────────
@nav_bp.route("/buildings/<code>", methods=["GET"])
def building_detail(code):
    """Return one building by short code, e.g. /api/buildings/ABLK"""
    b = get_building(code.upper())
    if not b:
        return jsonify({"status": "error",
                        "message": f"Building '{code}' not found"}), 404
    return jsonify({"status": "ok", "data": b})


# ── GET /api/get-location ──────────────────────────────────────
@nav_bp.route("/get-location", methods=["GET"])
def get_location():
    """
    Return the nearest campus building to given GPS coordinates.
    Query params: ?lat=17.596&lon=78.486
    Used by the frontend to auto-detect user's start point.
    """
    lat = request.args.get("lat", type=float, default=17.59670)
    lon = request.args.get("lon", type=float, default=78.48636)

    buildings = get_all_buildings()
    nearest   = min(
        buildings,
        key=lambda b: haversine_distance(lat, lon, b["latitude"], b["longitude"])
    )
    dist = haversine_distance(lat, lon, nearest["latitude"], nearest["longitude"])

    return jsonify({
        "status": "ok",
        "location": {
            "latitude":         lat,
            "longitude":        lon,
            "nearest_building": nearest["short_code"],
            "nearest_name":     nearest["name"],
            "nearest_dist_m":   round(dist, 1),
        }
    })


# ── GET /api/get-route ─────────────────────────────────────────
@nav_bp.route("/get-route", methods=["GET"])
def get_route():
    """
    Calculate the shortest walking route between two buildings.

    Query params:
      source      = short_code of start  (e.g. ABLK)
      destination = short_code of end    (e.g. CANT)
      algorithm   = astar | dijkstra     (default: astar)
      log         = 1 to save session    (default: 0)

    Returns path, step-by-step instructions, distances, and AR data.
    """
    source      = request.args.get("source",      "").upper()
    destination = request.args.get("destination", "").upper()
    algorithm   = request.args.get("algorithm",   "astar").lower()
    do_log      = request.args.get("log",         "0") == "1"

    # Validation
    if not source or not destination:
        return jsonify({"status": "error",
                        "message": "source and destination are required"}), 400
    if source == destination:
        return jsonify({"status": "error",
                        "message": "source and destination must be different"}), 400

    graph = build_graph()

    if source not in graph.nodes:
        return jsonify({"status": "error",
                        "message": f"Unknown location: {source}"}), 404
    if destination not in graph.nodes:
        return jsonify({"status": "error",
                        "message": f"Unknown location: {destination}"}), 404

    # Run pathfinding
    result = (astar(graph, source, destination)
              if algorithm == "astar"
              else dijkstra(graph, source, destination))

    if result is None:
        return jsonify({"status": "error",
                        "message": "No walking path found between these locations"}), 404

    # Build AR data (coordinates for each waypoint)
    ar_data = [
        {
            "code":      code,
            "name":      graph.nodes[code]["name"],
            "latitude":  graph.nodes[code]["latitude"],
            "longitude": graph.nodes[code]["longitude"],
            "icon":      graph.nodes[code]["icon"],
        }
        for code in result["path"]
    ]

    # Optionally log this session
    session_id = None
    if do_log:
        session_id = log_session(
            source, destination,
            result["total_dist"],
            request.headers.get("User-Agent", "")
        )

    return jsonify({
        "status":      "ok",
        "source":      source,
        "destination": destination,
        "algorithm":   result["algorithm"],
        "total_dist":  result["total_dist"],
        "node_count":  result["node_count"],
        "path":        result["path"],
        "steps":       result["steps"],
        "ar_data":     ar_data,
        "session_id":  session_id,
    })


# ── GET /api/graph ─────────────────────────────────────────────
@nav_bp.route("/graph", methods=["GET"])
def get_graph():
    """
    Return the full campus graph — all nodes (buildings) and
    edges (paths). Used by the frontend to draw the map.
    """
    buildings = get_all_buildings()
    paths     = get_all_paths()

    return jsonify({
        "status": "ok",
        "nodes": [
            {
                "id":       b["short_code"],
                "label":    b["name"],
                "lat":      b["latitude"],
                "lon":      b["longitude"],
                "category": b["category"],
                "icon":     b["icon"],
                "desc":     b["description"],
            }
            for b in buildings
        ],
        "edges": [
            {
                "from":       p["from_node"],
                "to":         p["to_node"],
                "distance_m": p["distance_m"],
                "path_type":  p["path_type"],
            }
            for p in paths
        ],
    })


# ── POST /api/session/complete ─────────────────────────────────
@nav_bp.route("/session/complete", methods=["POST"])
def finish_session():
    """Mark a navigation session as completed (user arrived)."""
    data = request.get_json(silent=True) or {}
    sid  = data.get("session_id")
    if not sid:
        return jsonify({"status": "error",
                        "message": "session_id is required"}), 400
    complete_session(int(sid))
    return jsonify({"status": "ok",
                    "message": f"Session {sid} marked as completed"})
