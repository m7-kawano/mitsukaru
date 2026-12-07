import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import create_app  # noqa: E402
from app.store import Store  # noqa: E402

HEADERS = {"X-Mitsukaru-Client": "web"}
STABLE = [5, 2, 4, 5, 2, 1, 4, 3]       # 安定・協調を重視
CHALLENGE = [1, 5, 3, 2, 5, 5, 1, 4]    # 挑戦・自由・成果を重視


@pytest.fixture
def store(tmp_path: Path) -> Store:
    return Store(tmp_path / "test.db")


@pytest.fixture
def client(store: Store) -> TestClient:
    with TestClient(create_app(store=store)) as c:
        yield c


def diagnose(client: TestClient, answers: list[int] = STABLE) -> dict[str, Any]:
    r = client.put("/api/me/diagnosis", json={"answers": answers}, headers=HEADERS)
    assert r.status_code == 200, r.text
    return r.json()
