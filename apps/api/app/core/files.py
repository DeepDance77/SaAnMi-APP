"""Sichere Verarbeitung hochgeladener Dateien (Nachrichtenanhänge, später Dokumente/Galerie).

- Inhalt wird geprüft, nicht die Dateiendung
- Bilder (JPEG/PNG/WebP) werden neu kodiert -> Metadaten (EXIF, GPS) entfernt, Größe begrenzt
- PDF wird an der Signatur erkannt und unverändert gespeichert
- Zufällige Dateinamen, Ablage außerhalb des Web-Verzeichnisses
"""

import io
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from PIL import Image, ImageOps, UnidentifiedImageError

from app.core.config import get_settings

IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
MAX_PIXELS = 40_000_000


class FileRejected(ValueError):
    def __init__(self, message: str, status_code: int = 415) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


@dataclass
class StoredFile:
    relative_path: str
    kind: str  # image | file
    mime_type: str
    size_bytes: int
    width: int | None = None
    height: int | None = None


def upload_root() -> Path:
    return Path(get_settings().upload_dir).resolve()


def _write(subdir: str, ext: str, data: bytes) -> str:
    folder = upload_root() / subdir
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(16)}.{ext}"
    (folder / name).write_bytes(data)
    return f"{subdir}/{name}"


def store_attachment(subdir: str, data: bytes, max_side: int = 2048) -> StoredFile:
    limit = get_settings().max_upload_mb * 1024 * 1024
    if len(data) > limit:
        raise FileRejected(f"Die Datei ist größer als {get_settings().max_upload_mb} MB.", 413)
    if not data:
        raise FileRejected("Die Datei ist leer.", 422)
    if data[:5] == b"%PDF-":
        return StoredFile(_write(subdir, "pdf", data), "file", "application/pdf", len(data))
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in IMAGE_FORMATS:
                raise FileRejected("Erlaubt sind Bilder (JPEG, PNG, WebP) und PDF-Dateien.")
            if probe.width * probe.height > MAX_PIXELS:
                raise FileRejected("Das Bild hat zu viele Pixel.", 413)
            probe.verify()
        with Image.open(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            img.save(out, format="WEBP", quality=85, method=4)
            webp = out.getvalue()
            return StoredFile(
                _write(subdir, "webp", webp),
                "image",
                "image/webp",
                len(webp),
                img.width,
                img.height,
            )
    except FileRejected:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as e:
        raise FileRejected("Erlaubt sind Bilder (JPEG, PNG, WebP) und PDF-Dateien.") from e


def resolve(relative: str) -> Path:
    base = upload_root()
    path = (base / relative).resolve()
    if base not in path.parents:
        raise FileRejected("Ungültiger Pfad.", 400)
    return path


def delete(relative: str | None) -> None:
    if not relative:
        return
    try:
        resolve(relative).unlink(missing_ok=True)
    except FileRejected:
        pass


@dataclass
class StoredImage:
    """Bild in zwei Größen, ohne Metadaten (EXIF/GPS entfernt)."""

    file: StoredFile
    thumb_path: str
    taken_at: datetime | None


def _exif_taken_at(img: Image.Image) -> datetime | None:
    """Aufnahmedatum aus EXIF (DateTimeOriginal), bevor alle Metadaten entfernt werden.
    Ohne Zeitzonenangabe gilt deutsche Zeit."""
    try:
        exif = img.getexif()
        sub = exif.get_ifd(0x8769)  # Exif-IFD
        raw = sub.get(36867) or exif.get(306)  # DateTimeOriginal, sonst DateTime
        if not raw:
            return None
        value = datetime.strptime(str(raw).strip(), "%Y:%m:%d %H:%M:%S")
        offset = sub.get(36881)  # OffsetTimeOriginal, z. B. "+02:00"
        if offset:
            sign = 1 if str(offset)[0] == "+" else -1
            hh, mm = str(offset)[1:].split(":")
            return value.replace(tzinfo=timezone(sign * timedelta(hours=int(hh), minutes=int(mm))))
        return value.replace(tzinfo=ZoneInfo("Europe/Berlin"))
    except (ValueError, TypeError, KeyError, IndexError):
        return None


def store_image(
    subdir: str, data: bytes, max_side: int = 4096, thumb_side: int = 480
) -> StoredImage:
    """Nur Bilder (JPEG, PNG, WebP): Inhalt geprüft, neu kodiert, Vorschaubild erzeugt."""
    limit = get_settings().max_upload_mb * 1024 * 1024
    if len(data) > limit:
        raise FileRejected(f"Die Datei ist größer als {get_settings().max_upload_mb} MB.", 413)
    if not data:
        raise FileRejected("Die Datei ist leer.", 422)
    try:
        with Image.open(io.BytesIO(data)) as probe:
            if probe.format not in IMAGE_FORMATS:
                raise FileRejected("Erlaubt sind Fotos im Format JPEG, PNG oder WebP.")
            if probe.width * probe.height > MAX_PIXELS:
                raise FileRejected("Das Bild hat zu viele Pixel.", 413)
            probe.verify()
        with Image.open(io.BytesIO(data)) as img:
            taken_at = _exif_taken_at(img)
            img = ImageOps.exif_transpose(img).convert("RGB")
            full = img.copy()
            full.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            out = io.BytesIO()
            full.save(out, format="WEBP", quality=85, method=4)
            webp = out.getvalue()
            small = img.copy()
            small.thumbnail((thumb_side, thumb_side), Image.Resampling.LANCZOS)
            tout = io.BytesIO()
            small.save(tout, format="WEBP", quality=75, method=4)
            main = StoredFile(
                _write(subdir, "webp", webp),
                "image",
                "image/webp",
                len(webp),
                full.width,
                full.height,
            )
            thumb = _write(subdir, "webp", tout.getvalue())
            return StoredImage(main, thumb, taken_at)
    except FileRejected:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError) as e:
        raise FileRejected("Erlaubt sind Fotos im Format JPEG, PNG oder WebP.") from e
