import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.catalog import Catalog  # noqa: E402
from app.main import create_app  # noqa: E402
from app.store import Store  # noqa: E402

HEADERS = {"X-Mitsukaru-Client": "web"}
STABLE = [5, 2]      # 安定5・成長2
CHALLENGE = [2, 5]   # 安定2・成長5
MIDDLE = [3, 3]
LOW = [1, 1]


@pytest.fixture
def store(tmp_path: Path) -> Store:
    return Store(tmp_path / "test.db")


@pytest.fixture
def cat() -> Catalog:
    """DBにつながない（概算値）。本物のDBの値は test_db_source.py で形だけ確かめる"""
    return Catalog(use_db=False)


@pytest.fixture
def client(store: Store, cat: Catalog) -> TestClient:
    with TestClient(create_app(store=store, cat=cat)) as c:
        yield c


def diagnose(client: TestClient, answers: list[int] = STABLE) -> dict[str, Any]:
    r = client.put("/api/me/diagnosis", json={"answers": answers}, headers=HEADERS)
    assert r.status_code == 200, r.text
    return r.json()
