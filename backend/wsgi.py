"""WSGI entry point: ``flask --app wsgi run`` (run from the backend/ folder)."""
from skylens.web.app import create_app

app = create_app()
