"""Android-APK prüfen, ohne Android-Werkzeuge: Paketname, Version und Signaturzertifikat.

- Version und Paketname stehen in der binären AndroidManifest.xml (AXML-Format).
- Das Zertifikat steht im „APK Signing Block“ (Signaturschema v2/v3) vor dem
  Zentralverzeichnis der ZIP-Datei. Wir lesen das erste Zertifikat des ersten Unterzeichners
  und bilden den SHA-256-Fingerabdruck – derselbe Wert, den `apksigner verify --print-certs`
  als „certificate SHA-256 digest“ ausgibt.

Hier wird NICHT die kryptografische Signatur nachgerechnet (das übernimmt Android bei der
Installation). Der Fingerabdruck dient dazu, versehentlich falsch signierte Dateien
abzulehnen: Android würde ein Update mit anderem Schlüssel ohnehin verweigern.
"""

import hashlib
import struct
import zipfile
from dataclasses import dataclass
from pathlib import Path

MAX_MANIFEST_BYTES = 4 * 1024 * 1024

# Ressourcen-IDs der Android-Attribute (falls der Name im Stringpool fehlt)
_ATTR_IDS = {0x0101021B: "versionCode", 0x0101021C: "versionName"}

_SIG_BLOCK_MAGIC = b"APK Sig Block 42"
_V2_ID = 0x7109871A
_V3_IDS = (0xF05368C0, 0x1B93AD61)


class ApkError(ValueError):
    """Datei ist keine brauchbare APK."""


@dataclass(frozen=True)
class ApkInfo:
    package: str
    version_name: str
    version_code: int
    signer_sha256: str  # klein geschrieben, ohne Doppelpunkte


def inspect_apk(path: Path) -> ApkInfo:
    try:
        with zipfile.ZipFile(path) as zf:
            try:
                info = zf.getinfo("AndroidManifest.xml")
            except KeyError as e:
                raise ApkError("In der Datei fehlt AndroidManifest.xml – keine Android-App.") from e
            if info.file_size > MAX_MANIFEST_BYTES:
                raise ApkError("AndroidManifest.xml ist unplausibel groß.")
            manifest = zf.read(info)
    except zipfile.BadZipFile as e:
        raise ApkError("Die Datei ist keine APK (kein gültiges ZIP-Archiv).") from e
    attrs = parse_manifest(manifest)
    package = attrs.get("package")
    name = attrs.get("versionName")
    code = attrs.get("versionCode")
    if not isinstance(package, str) or not isinstance(name, str) or not isinstance(code, int):
        raise ApkError("Paketname oder Version fehlen in der App.")
    with path.open("rb") as f:
        signer = signer_sha256(f.read())
    return ApkInfo(package, name, code, signer)


# ------------------------------------------------------------------ AXML


def _u16(b: bytes, o: int) -> int:
    return struct.unpack_from("<H", b, o)[0]


def _u32(b: bytes, o: int) -> int:
    return struct.unpack_from("<I", b, o)[0]


def _strings(b: bytes, start: int) -> list[str]:
    header_size = _u16(b, start + 2)
    count = _u32(b, start + 8)
    flags = _u32(b, start + 16)
    strings_start = _u32(b, start + 20)
    utf8 = bool(flags & 0x100)
    if count > 100_000:
        raise ApkError("Stringtabelle unplausibel.")
    out: list[str] = []
    for i in range(count):
        off = start + strings_start + _u32(b, start + header_size + 4 * i)
        if utf8:
            n = b[off]  # Zeichenanzahl (überspringen)
            off += 2 if n & 0x80 else 1
            n = b[off]
            if n & 0x80:
                n = ((n & 0x7F) << 8) | b[off + 1]
                off += 2
            else:
                off += 1
            out.append(b[off : off + n].decode("utf-8", "replace"))
        else:
            n = _u16(b, off)
            off += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | _u16(b, off)
                off += 2
            out.append(b[off : off + 2 * n].decode("utf-16-le", "replace"))
    return out


def parse_manifest(b: bytes) -> dict[str, str | int]:
    """Attribute des <manifest>-Elements (package, versionCode, versionName)."""
    try:
        if len(b) < 8 or _u16(b, 0) != 0x0003:
            raise ApkError("AndroidManifest.xml ist nicht im Android-Binärformat.")
        pos = _u16(b, 2)
        end = min(len(b), _u32(b, 4))
        strings: list[str] = []
        res_ids: list[int] = []
        while pos + 8 <= end:
            ctype, hsize, csize = _u16(b, pos), _u16(b, pos + 2), _u32(b, pos + 4)
            if csize < 8 or pos + csize > end:
                raise ApkError("AndroidManifest.xml ist beschädigt.")
            if ctype == 0x0001:
                strings = _strings(b, pos)
            elif ctype == 0x0180:
                res_ids = [_u32(b, pos + 8 + 4 * i) for i in range((csize - 8) // 4)]
            elif ctype == 0x0102:
                ext = pos + hsize
                name = strings[_u32(b, ext + 4)]
                if name != "manifest":
                    raise ApkError("AndroidManifest.xml beginnt nicht mit <manifest>.")
                a_start, a_size, a_count = _u16(b, ext + 8), _u16(b, ext + 10), _u16(b, ext + 12)
                out: dict[str, str | int] = {}
                for i in range(a_count):
                    a = ext + a_start + i * a_size
                    name_idx, raw, dtype, data = (
                        _u32(b, a + 4),
                        _u32(b, a + 8),
                        b[a + 15],
                        _u32(b, a + 16),
                    )
                    key = strings[name_idx] if name_idx < len(strings) else ""
                    if not key and name_idx < len(res_ids):
                        key = _ATTR_IDS.get(res_ids[name_idx], "")
                    if dtype == 0x03 or (raw != 0xFFFFFFFF and dtype not in (0x10, 0x11)):
                        out[key] = strings[data if dtype == 0x03 else raw]
                    elif dtype in (0x10, 0x11):
                        out[key] = data
                return out
            pos += csize
    except (IndexError, struct.error) as e:
        raise ApkError("AndroidManifest.xml ist beschädigt.") from e
    raise ApkError("AndroidManifest.xml enthält kein <manifest>-Element.")


# ------------------------------------------------------------------ Signaturblock


def _lp(b: bytes, o: int, limit: int) -> tuple[bytes, int]:
    """Längenpräfix (u32) lesen -> (Inhalt, nächste Position)."""
    n = _u32(b, o)
    if o + 4 + n > limit:
        raise ApkError("Signaturblock ist beschädigt.")
    return b[o + 4 : o + 4 + n], o + 4 + n


def signer_sha256(data: bytes) -> str:
    try:
        eocd = data.rfind(b"PK\x05\x06", max(0, len(data) - 65_557))
        if eocd < 0:
            raise ApkError("Die Datei ist keine APK (Ende des ZIP-Archivs fehlt).")
        cd_offset = _u32(data, eocd + 16)
        if cd_offset < 32 or data[cd_offset - 16 : cd_offset] != _SIG_BLOCK_MAGIC:
            raise ApkError(
                "Die App ist nicht (mit Signaturschema v2/v3) signiert und lässt sich so nicht "
                "installieren."
            )
        size = struct.unpack_from("<Q", data, cd_offset - 24)[0]
        start = cd_offset - size - 8
        if start < 0 or struct.unpack_from("<Q", data, start)[0] != size:
            raise ApkError("Signaturblock ist beschädigt.")
        pos, limit = start + 8, cd_offset - 24
        blocks: dict[int, bytes] = {}
        while pos + 12 <= limit:
            n = struct.unpack_from("<Q", data, pos)[0]
            if n < 4 or pos + 8 + n > limit:
                raise ApkError("Signaturblock ist beschädigt.")
            blocks[_u32(data, pos + 8)] = data[pos + 12 : pos + 8 + n]
            pos += 8 + n
        value = blocks.get(_V2_ID) or next((blocks[i] for i in _V3_IDS if i in blocks), None)
        if value is None:
            raise ApkError("Die App enthält keine v2/v3-Signatur.")
        signers, _ = _lp(value, 0, len(value))
        signer, _ = _lp(signers, 0, len(signers))
        signed_data, _ = _lp(signer, 0, len(signer))
        _digests, o = _lp(signed_data, 0, len(signed_data))
        certs, _ = _lp(signed_data, o, len(signed_data))
        cert, _ = _lp(certs, 0, len(certs))
        if not cert:
            raise ApkError("Die App enthält kein Signaturzertifikat.")
        return hashlib.sha256(cert).hexdigest()
    except struct.error as e:
        raise ApkError("Signaturblock ist beschädigt.") from e
