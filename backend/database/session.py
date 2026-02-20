"""
Database engine and session factory.
Uses SQLite for local development — zero infrastructure needed.
"""

from pathlib import Path
from sqlmodel import create_engine, Session, SQLModel

DB_PATH = Path(__file__).parent.parent / "data" / "worldgen.db"
DB_PATH.parent.mkdir(parents=True, exist_ok=True)

engine = create_engine(f"sqlite:///{DB_PATH}", echo=False)


def create_db_and_tables() -> None:
    SQLModel.metadata.create_all(engine)


def get_session():
    with Session(engine) as session:
        yield session
