"""Android-App zum Herunterladen: /api/v1/app/android.

- Der Administrator lädt die fertige APK (aus GitHub Actions) hoch. Geprüft werden Paketname,
  Version (nicht älter als die vorhandene) und das Signaturzertifikat: Es muss zu dem der
  ersten hochgeladenen APK passen, sonst ließe sich das Update auf den Handys nicht über die
  installierte App spielen.
- Alle Angemeldeten sehen die aktuelle Version; die App vergleicht sie mit ihrer eigenen und
  zeigt bei einer neueren einen Hinweis.
- Heruntergeladen wird über einen kurzlebigen, signierten Link (15 Minuten). So kann der
  Browser des Handys die Datei direkt laden, ohne dass ein Zugangstoken in der Adresse steht.

Ablage: <UPLOAD_DIR>/app-releases/ (nur die neueste APK + latest.json). Nicht im Backup –
die APK lässt sich jederzeit neu bauen bzw. hochladen.
"""

import base64
import contextlib
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core import files
from app.core.apk import ApkError, inspect_apk
from app.core.config import get_settings
from app.core.ratelimit import apk_download_limiter, client_ip, enforce
from app.db.session import get_db
from app.modules.auth.audit import log_event
from app.modules.auth.deps import CurrentUser, get_current_user

router = APIRouter(prefix="/app", tags=["app"])
Db = Depends(get_db)
Auth = Depends(get_current_user)

ANDROID_PACKAGE = "de.saanmi.app"
MAX_APK_BYTES = 150 * 1024 * 1024
LINK_SECONDS = 15 * 60
_CHUNK = 1024 * 1024


class AndroidRelease(BaseModel):
    version: str
    version_code: int
    size_bytes: int
    sha256: str
    signer_sha256: str
    uploaded_at: datetime


class DownloadLink(BaseModel):
    url: str  # relativ zur API-Basis, z. B. /v1/app/android/download/…
    expires_at: datetime


def _dir() -> Path:
    return files.upload_root() / "app-releases"


def _meta_path() -> Path:
    return _dir() / "latest.json"


def _load() -> dict | None:
    try:
        return json.loads(_meta_path().read_text("utf-8"))
    except (FileNotFoundError, ValueError):
        return None


def _release(meta: dict) -> AndroidRelease:
    return AndroidRelease(**{k: meta[k] for k in AndroidRelease.model_fields})


def _sign(payload: str) -> str:
    key = get_settings().secret_key.encode()
    mac = hmac.new(key, b"apk-download|" + payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(mac).rstrip(b"=").decode()


@router.get("/android", response_model=AndroidRelease)
def latest_android(current: CurrentUser = Auth) -> AndroidRelease:
    meta = _load()
    if meta is None:
        raise HTTPException(404, detail="Es ist noch keine Android-App hinterlegt.")
    return _release(meta)


@router.post("/android", response_model=AndroidRelease, status_code=201)
async def upload_android(
    request: Request,
    file: Annotated[UploadFile, File()],
    current: CurrentUser = Auth,
    db: Session = Db,
) -> AndroidRelease:
    if not current.is_admin:
        raise HTTPException(403, detail="Nur Administratoren können eine App-Version hochladen.")
    folder = _dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / f".upload-{secrets.token_hex(8)}.apk"
    digest = hashlib.sha256()
    size = 0
    try:
        with tmp.open("wb") as out:
            while chunk := await file.read(_CHUNK):
                size += len(chunk)
                if size > MAX_APK_BYTES:
                    raise HTTPException(413, detail="Die Datei ist größer als 150 MB.")
                digest.update(chunk)
                out.write(chunk)
        if size == 0:
            raise HTTPException(422, detail="Die Datei ist leer.")
        try:
            info = inspect_apk(tmp)
        except ApkError as e:
            raise HTTPException(422, detail=str(e)) from e
        if info.package != ANDROID_PACKAGE:
            raise HTTPException(
                422, detail=f"Das ist nicht die SaAnMi APP (Paket „{info.package}“)."
            )
        old = _load()
        if old is not None:
            if info.signer_sha256 != old["signer_sha256"]:
                raise HTTPException(
                    409,
                    detail=(
                        "Die App ist mit einem anderen Schlüssel signiert als die bisherige. "
                        "Android würde das Update ablehnen. Bitte mit dem eigenen Schlüssel bauen "
                        "(GitHub-Secrets prüfen)."
                    ),
                )
            if info.version_code < old["version_code"]:
                raise HTTPException(
                    409,
                    detail=f"Version {info.version_name} ist älter als die hinterlegte "
                    f"Version {old['version']}.",
                )
        name = f"SaAnMi-APP-{info.version_code}-{secrets.token_hex(4)}.apk"
        tmp.replace(folder / name)
        meta = {
            "version": info.version_name,
            "version_code": info.version_code,
            "size_bytes": size,
            "sha256": digest.hexdigest(),
            "signer_sha256": info.signer_sha256,
            "uploaded_at": datetime.now(UTC).isoformat(),
            "file": name,
        }
        meta_tmp = folder / ".latest.json.tmp"
        meta_tmp.write_text(json.dumps(meta, indent=2), "utf-8")
        os.replace(meta_tmp, _meta_path())
        if old is not None and old.get("file") and old["file"] != name:
            (folder / old["file"]).unlink(missing_ok=True)
    finally:
        with contextlib.suppress(FileNotFoundError):
            tmp.unlink()
    log_event(
        db,
        "android_app_uploaded",
        request=request,
        user_id=current.id,
        version=info.version_name,
        version_code=info.version_code,
    )
    db.commit()
    return _release(meta)


@router.post("/android/link", response_model=DownloadLink)
def android_link(current: CurrentUser = Auth) -> DownloadLink:
    meta = _load()
    if meta is None:
        raise HTTPException(404, detail="Es ist noch keine Android-App hinterlegt.")
    exp = int(time.time()) + LINK_SECONDS
    payload = f"{meta['version_code']}.{exp}"
    return DownloadLink(
        url=f"/v1/app/android/download/{payload}.{_sign(payload)}",
        expires_at=datetime.fromtimestamp(exp, UTC),
    )


@router.get("/android/download/{token}")
def android_download(token: str, request: Request) -> FileResponse:
    """Öffentlich erreichbar, aber nur mit gültigem, kurzlebigem Link (siehe SECURITY.md)."""
    enforce(apk_download_limiter, client_ip(request))
    invalid = HTTPException(404, detail="Der Download-Link ist ungültig oder abgelaufen.")
    try:
        code_s, exp_s, sig = token.split(".")
        code, exp = int(code_s), int(exp_s)
    except ValueError as e:
        raise invalid from e
    if not hmac.compare_digest(sig, _sign(f"{code}.{exp}")) or exp < time.time():
        raise invalid
    meta = _load()
    if meta is None or meta["version_code"] != code:
        raise invalid
    path = _dir() / meta["file"]
    if not path.is_file():
        raise invalid
    return FileResponse(
        path,
        media_type="application/vnd.android.package-archive",
        filename=f"SaAnMi-APP-{meta['version']}.apk",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )
