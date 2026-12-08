"""公開用：組み立て済みの画面（frontend/dist）を API と同じサーバーから配信する。

画面と API が同じ URL になるので、Cookie（SameSite=Lax）や CORS の設定を変えずに動く。
frontend/dist が無いとき（./dev.sh での開発中）は何もしない。
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


def mount_frontend(app: FastAPI) -> None:
    if not (DIST / "index.html").exists():
        return
    if (DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)
        target = (DIST / path).resolve()
        if path and target.is_file() and DIST in target.parents:
            return FileResponse(target)
        return FileResponse(DIST / "index.html")
