"""
backend/app.py
==============
Flask application entry point.

This file:
  1. Creates the Flask app
  2. Registers all API routes
  3. Serves the frontend HTML/CSS/JS files
  4. Initialises the database on first run

Run locally:
    cd AR-CAMPUS_NAVIGATOR/backend
    python app.py

Production (Render, Railway):
    gunicorn -w 2 -b 0.0.0.0:$PORT app:app
"""

import os
import sys

# Make sure Python can find our local modules (models, routes, utils)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from flask import Flask, send_from_directory, jsonify
from models.database import init_db
from routes.navigation import nav_bp

# Path to the frontend folder (HTML, CSS, JS)
FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend")


def create_app():
    """Application factory — creates and configures the Flask app."""

    app = Flask(
        __name__,
        static_folder=FRONTEND_DIR,
        static_url_path="/static"
    )

    app.config["SECRET_KEY"] = os.environ.get("SECRET_KEY", "campus-nav-secret-2024")
    app.config["DEBUG"]      = os.environ.get("FLASK_DEBUG", "1") == "1"

    # ── CORS headers ───────────────────────────────────────────
    # Allow the frontend (even on a different port) to call the API
    @app.after_request
    def add_cors_headers(response):
        response.headers["Access-Control-Allow-Origin"]  = "*"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
        return response

    # ── Register API blueprint ─────────────────────────────────
    # All routes defined in navigation.py are prefixed with /api
    app.register_blueprint(nav_bp, url_prefix="/api")

    # ── Health check ───────────────────────────────────────────
    @app.route("/health")
    def health():
        return jsonify({"status": "healthy", "service": "AR-CAMPUS_NAVIGATOR"})

    # ── Serve frontend ─────────────────────────────────────────
    # The Flask server also serves the HTML/CSS/JS files
    # so users only need to visit one URL: http://localhost:8080

    @app.route("/")
    def index():
        """Serve the main frontend page."""
        return send_from_directory(FRONTEND_DIR, "index.html")

    @app.route("/<path:filename>")
    def frontend_files(filename):
        """Serve any frontend file (styles.css, script.js, etc.)."""
        return send_from_directory(FRONTEND_DIR, filename)

    return app


# Create the app instance (needed by gunicorn in production)
app = create_app()


# ── Development server ─────────────────────────────────────────
if __name__ == "__main__":
    print("")
    print("=" * 52)
    print("   AR-CAMPUS_NAVIGATOR  —  Development Server")
    print("=" * 52)

    # Create tables and seed data on first run
    init_db()

    port = int(os.environ.get("PORT", 8080))
    print(f"   Server: http://localhost:{port}")
    print(f"   API:    http://localhost:{port}/api/graph")
    print(f"   Stop:   Ctrl+C")
    print("=" * 52)
    print("")

    app.run(host="0.0.0.0", port=port, debug=app.config["DEBUG"])
