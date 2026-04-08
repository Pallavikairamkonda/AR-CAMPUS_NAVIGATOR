web: cd backend && python -c "import sys; sys.path.insert(0,'.'); from models.database import init_db; init_db()" && gunicorn -w 2 -b 0.0.0.0:$PORT app:app
