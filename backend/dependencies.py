"""Shared FastAPI dependencies."""

from database.session import get_session

# Re-export so routers can do: from dependencies import get_db
get_db = get_session
