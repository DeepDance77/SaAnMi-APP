"""Profilbilder: sicher prüfen, neu kodieren, speichern.

- Inhalt wird mit Pillow dekodiert (nicht der Dateiendung vertraut)
- Nur JPEG, PNG, WebP; Begrenzung von Dateigröße und Pixelzahl (Schutz vor "Decompression Bombs")
- Ausrichtung übernommen, dann neu als WebP gespeichert -> alle Metadaten (EXIF inkl. GPS) entfernt
- Zufälliger Dateiname, Ablage außerhalb des Web-Verzeichnisses, Auslieferung nur nach Rechteprüfung
"""

import io
import secrets
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings
from app.modules.users.service import ServiceError

ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_PIXELS = 40_000_000  # z. B. 8000 x 5000
AVATAR_SIZE = 512


def avatar_dir() -> Path:
    path = Path(get_settings().upload_dir) / "avatars"
    path.mkdir(parents=True, exist_ok=True)
    return path


def process_avatar(data: bytes) -> bytes:
    if len(data) > get_settings().max_avatar_mb * 1024 * 1024:
        raise ServiceError(f"Das Bild ist größer als {get_settings().max_avatar_mb} MB.", 413)
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise ServiceError("Erlaubt sind nur JPEG-, PNG- und WebP-Bilder.", 415)
            if probe.width * probe.height > MAX_PIXELS:
                raise ServiceError("Das Bild hat zu viele Pixel.", 413)
            probe.verify()
        with Image.open(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            img = img.convert("RGB")
            img = ImageOps.fit(img, (AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="WEBP", quality=85, method=4)
            return out.getvalue()
    except ServiceError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as e:
        raise ServiceError("Die Datei ist kein gültiges Bild.", 415) from e


def store_avatar(user_id: uuid.UUID, webp: bytes) -> str:
    """Speichert das Bild und liefert den relativen Pfad (für die Datenbank)."""
    name = f"{user_id}-{secrets.token_hex(8)}.webp"
    (avatar_dir() / name).write_bytes(webp)
    return f"avatars/{name}"


def avatar_file(relative: str) -> Path:
    base = Path(get_settings().upload_dir).resolve()
    path = (base / relative).resolve()
    if base not in path.parents:  # Schutz vor Pfadmanipulation
        raise ServiceError("Ungültiger Pfad.", 400)
    return path


def delete_avatar_file(relative: str | None) -> None:
    if not relative:
        return
    try:
        avatar_file(relative).unlink(missing_ok=True)
    except ServiceError:
        pass
