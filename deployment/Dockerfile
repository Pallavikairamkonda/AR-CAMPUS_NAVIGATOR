FROM python:3.11-slim
WORKDIR /app
RUN apt-get update && apt-get install -y sqlite3 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY database/ ./database/
RUN mkdir -p /app/database
ENV PORT=8080
ENV DB_PATH=/app/database/campus.db
CMD ["sh", "-c", "cd backend && python -c 'import sys; sys.path.insert(0,\".\"); from models.database import init_db; init_db()' && gunicorn -w 2 -b 0.0.0.0:$PORT app:app"]
