"""
backend/utils/pathfinding.py
============================
Two shortest-path algorithms for campus navigation:

  1. Dijkstra  — guaranteed shortest path, explores all nodes
  2. A*        — faster than Dijkstra, uses GPS distance as a hint

Both return the same result format so they are interchangeable.

Also contains:
  - Haversine formula  (real GPS distance between two coordinates)
  - Compass bearing    (which direction to walk)
  - CampusGraph class  (stores nodes + edges)
"""

import heapq
import math


# ══════════════════════════════════════════════════════════════
#   GPS MATH UTILITIES
# ══════════════════════════════════════════════════════════════

def haversine_distance(lat1, lon1, lat2, lon2):
    """
    Calculate real-world distance in METRES between two GPS points.
    Uses the Haversine formula (accounts for Earth's curvature).
    """
    R  = 6_371_000                       # Earth radius in metres
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a  = math.sin(dp/2)**2 + math.cos(p1) * math.cos(p2) * math.sin(dl/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def bearing(lat1, lon1, lat2, lon2):
    """
    Calculate compass bearing (0–360°) from point A to point B.
    0° = North, 90° = East, 180° = South, 270° = West.
    """
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    x  = math.sin(dl) * math.cos(p2)
    y  = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def bearing_to_direction(deg):
    """Convert a bearing angle to a compass direction label like 'NE' or 'SW'."""
    dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
    return dirs[round(deg / 45) % 8]


# ══════════════════════════════════════════════════════════════
#   CAMPUS GRAPH
# ══════════════════════════════════════════════════════════════

class CampusGraph:
    """
    Undirected weighted graph representing the campus map.

    Nodes = buildings (short codes like 'ABLK', 'CANT')
    Edges = walkable paths with distance weights (metres)
    """

    def __init__(self):
        self.graph = {}    # {code: [(neighbour_code, distance), ...]}
        self.nodes = {}    # {code: {name, latitude, longitude, ...}}

    def add_node(self, code, data):
        """Register a campus location."""
        self.nodes[code] = data
        self.graph.setdefault(code, [])

    def add_edge(self, u, v, distance):
        """Add a two-way walkable path between two locations."""
        self.graph.setdefault(u, []).append((v, distance))
        self.graph.setdefault(v, []).append((u, distance))

    def neighbours(self, node):
        """Return list of (neighbour, distance) for a given node."""
        return self.graph.get(node, [])


# ══════════════════════════════════════════════════════════════
#   DIJKSTRA'S ALGORITHM
# ══════════════════════════════════════════════════════════════

def dijkstra(graph, source, destination):
    """
    Find the shortest path using Dijkstra's algorithm.

    How it works:
      - Start at source with distance 0
      - Always expand the node with the smallest known distance
      - Update distances to neighbours if a shorter route is found
      - Stop when destination is reached

    Returns a dict with path, steps, total_dist — or None if no path.
    """
    if source not in graph.nodes or destination not in graph.nodes:
        return None

    dist = {n: float("inf") for n in graph.nodes}
    prev = {n: None for n in graph.nodes}
    dist[source] = 0.0
    pq   = [(0.0, source)]   # (cumulative_distance, node)

    while pq:
        d, u = heapq.heappop(pq)
        if d > dist[u]:
            continue          # stale entry in priority queue
        if u == destination:
            break
        for v, w in graph.neighbours(u):
            alt = dist[u] + w
            if alt < dist[v]:
                dist[v] = alt
                prev[v] = u
                heapq.heappush(pq, (alt, v))

    if dist[destination] == float("inf"):
        return None           # no route exists

    path = _reconstruct_path(prev, source, destination)
    return _build_result(graph, path, dist[destination], "dijkstra")


# ══════════════════════════════════════════════════════════════
#   A* ALGORITHM
# ══════════════════════════════════════════════════════════════

def astar(graph, source, destination):
    """
    Find the shortest path using A* (pronounced 'A-star').

    How it differs from Dijkstra:
      - Uses a HEURISTIC  h(n)  = straight-line GPS distance to destination
      - This guides the search toward the destination, making it faster
      - The heuristic is 'admissible' (never overestimates), so the result
        is still guaranteed to be the shortest path

    Returns same structure as dijkstra().
    """
    if source not in graph.nodes or destination not in graph.nodes:
        return None

    dest_data = graph.nodes[destination]

    def h(node):
        """Heuristic: real GPS distance from node to destination."""
        nd = graph.nodes[node]
        return haversine_distance(
            nd["latitude"], nd["longitude"],
            dest_data["latitude"], dest_data["longitude"]
        )

    g_score = {n: float("inf") for n in graph.nodes}
    prev    = {n: None for n in graph.nodes}
    g_score[source] = 0.0
    open_set = [(h(source), source)]
    closed   = set()

    while open_set:
        _, u = heapq.heappop(open_set)
        if u in closed:
            continue
        closed.add(u)
        if u == destination:
            break
        for v, w in graph.neighbours(u):
            if v in closed:
                continue
            tg = g_score[u] + w
            if tg < g_score[v]:
                prev[v]    = u
                g_score[v] = tg
                heapq.heappush(open_set, (tg + h(v), v))

    if g_score[destination] == float("inf"):
        return None

    path = _reconstruct_path(prev, source, destination)
    return _build_result(graph, path, g_score[destination], "astar")


# ══════════════════════════════════════════════════════════════
#   SHARED HELPERS
# ══════════════════════════════════════════════════════════════

def _reconstruct_path(prev, source, destination):
    """Walk predecessor map backwards from destination to source."""
    path = []
    cur  = destination
    while cur is not None:
        path.append(cur)
        cur = prev[cur]
    path.reverse()
    return path if path and path[0] == source else []


def _build_result(graph, path, total_dist, algorithm):
    """
    Build the full navigation result with step-by-step instructions,
    compass bearings, and distance for each leg of the journey.
    """
    steps = []
    for i in range(len(path) - 1):
        u, v   = path[i], path[i + 1]
        ud, vd = graph.nodes[u], graph.nodes[v]

        edge_dist = haversine_distance(
            ud["latitude"], ud["longitude"],
            vd["latitude"], vd["longitude"]
        )
        brg       = bearing(ud["latitude"], ud["longitude"],
                            vd["latitude"], vd["longitude"])
        direction = bearing_to_direction(brg)

        steps.append({
            "step":        i + 1,
            "from_code":   u,
            "from_name":   ud.get("name", u),
            "to_code":     v,
            "to_name":     vd.get("name", v),
            "distance_m":  round(edge_dist, 1),
            "bearing_deg": round(brg, 1),
            "direction":   direction,
            "instruction": f"Head {direction} for {round(edge_dist)}m toward {vd.get('name', v)}"
        })

    return {
        "path":       path,
        "total_dist": round(total_dist, 1),
        "steps":      steps,
        "algorithm":  algorithm,
        "node_count": len(path)
    }
