"""
WorldGen Backend API
FastAPI server — WorldLabs world generation + SQLite persistence.
Mirrors isaacgym backend architecture.
"""

from dotenv import load_dotenv
load_dotenv()  # load backend/.env before anything else reads os.environ

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from database.session import create_db_and_tables
from routers import health, worlds, upload


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_db_and_tables()
    yield


app = FastAPI(
    title="WorldGen API",
    description="Backend for iPhone photo → WorldLabs 3D world generation",
    version="1.0.0",
    lifespan=lifespan,
)

_CORS_ORIGINS = os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:3000,http://localhost:3001",
).split(",")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router, tags=["Health"])
app.include_router(worlds.router, prefix="/worlds", tags=["Worlds"])
app.include_router(upload.router, prefix="/upload", tags=["Upload"])


@app.get("/")
async def root():
    return {
        "name": "WorldGen API",
        "version": "1.0.0",
        "docs": "/docs",
        "endpoints": {
            "health": "/health",
            "worlds": "/worlds",
            "upload": "/upload",
        },
    }
