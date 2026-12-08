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
def cat(tmp_path: Path) -> Catalog:
    """DBにも控え（db_snapshot.json）にもつながない（概算値）。DBの値の形は test_db_source.py で確かめる"""
    import shutil

    from app import config
    for f in ("meta.json", "industries.json"):
        shutil.copy(config.DATA_DIR / f, tmp_path / f)
    return Catalog(data_dir=tmp_path, use_db=False)


@pytest.fixture
def client(store: Store, cat: Catalog) -> TestClient:
    with TestClient(create_app(store=store, cat=cat)) as c:
        yield c


def diagnose(client: TestClient, answers: list[int] = STABLE) -> dict[str, Any]:
    r = client.put("/api/me/diagnosis", json={"answers": answers}, headers=HEADERS)
    assert r.status_code == 200, r.text
    return r.json()
