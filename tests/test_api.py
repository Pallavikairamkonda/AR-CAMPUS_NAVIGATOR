"""
tests/test_api.py
=================
Automated API tests for AR-CAMPUS_NAVIGATOR.

Run:
    cd AR-CAMPUS_NAVIGATOR
    pip install pytest
    python -m pytest tests/ -v
"""

import sys, os, pytest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
os.environ["DB_PATH"] = "/tmp/test_campus.db"

from models.database import init_db
from app import create_app

@pytest.fixture(scope="module")
def client():
    init_db()
    app = create_app()
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c

def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.get_json()["status"] == "healthy"

def test_buildings(client):
    r = client.get("/api/buildings")
    d = r.get_json()
    assert d["count"] == 6
    codes = [b["short_code"] for b in d["data"]]
    assert "ABLK" in codes and "CANT" in codes

def test_building_detail(client):
    r = client.get("/api/buildings/ABLK")
    assert r.status_code == 200
    assert r.get_json()["data"]["name"] == "A Block"

def test_building_not_found(client):
    assert client.get("/api/buildings/GATE").status_code == 404

def test_graph(client):
    d = client.get("/api/graph").get_json()
    assert len(d["nodes"]) == 6
    assert len(d["edges"]) == 9

def test_route_astar(client):
    r = client.get("/api/get-route?source=ABLK&destination=CANT&algorithm=astar")
    d = r.get_json()
    assert d["status"] == "ok"
    assert d["path"][0] == "ABLK"
    assert d["path"][-1] == "CANT"
    assert d["total_dist"] > 0
    assert len(d["steps"]) > 0

def test_route_dijkstra(client):
    r = client.get("/api/get-route?source=BBLK&destination=KBLK&algorithm=dijkstra")
    d = r.get_json()
    assert d["algorithm"] == "dijkstra"
    assert d["path"][-1] == "KBLK"

def test_algorithms_agree(client):
    r1 = client.get("/api/get-route?source=ABLK&destination=KBLK&algorithm=astar").get_json()
    r2 = client.get("/api/get-route?source=ABLK&destination=KBLK&algorithm=dijkstra").get_json()
    assert abs(r1["total_dist"] - r2["total_dist"]) < 1.0

def test_same_source_destination(client):
    assert client.get("/api/get-route?source=ABLK&destination=ABLK").status_code == 400

def test_missing_params(client):
    assert client.get("/api/get-route?source=ABLK").status_code == 400

def test_unknown_location(client):
    assert client.get("/api/get-route?source=GATE&destination=ABLK").status_code == 404

def test_frontend_served(client):
    assert client.get("/").status_code == 200
    assert client.get("/styles.css").status_code == 200
    assert client.get("/script.js").status_code == 200
