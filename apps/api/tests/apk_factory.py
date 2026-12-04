"""Baut kleine, aber formal echte APK-Dateien für Tests (binäres Manifest + v2-Signaturblock).

Das Gegenstück im Produktivcode ist app/core/apk.py. Zusätzlich prüft der Android-Workflow
den Parser bei jedem Bau gegen die echte, von Gradle erzeugte APK (apksigner als Referenz).
"""

import io
import struct
import zipfile

ANDROID_NS = "http://schemas.android.com/apk/res/android"


def _lp(b: bytes) -> bytes:
    return struct.pack("<I", len(b)) + b


def _string_pool(strings: list[str], utf8: bool) -> bytes:
    data = b""
    offsets = []
    for s in strings:
        offsets.append(len(data))
        if utf8:
            raw = s.encode()
            data += bytes([len(s), len(raw)]) + raw + b"\0"
        else:
            data += struct.pack("<H", len(s)) + s.encode("utf-16-le") + b"\0\0"
    while len(data) % 4:
        data += b"\0"
    header_size = 28
    strings_start = header_size + 4 * len(strings)
    size = strings_start + len(data)
    header = struct.pack(
        "<HHIIIIII",
        0x0001,
        header_size,
        size,
        len(strings),
        0,
        0x100 if utf8 else 0,
        strings_start,
        0,
    )
    return header + b"".join(struct.pack("<I", o) for o in offsets) + data


def manifest_axml(
    package: str,
    version_name: str,
    version_code: int,
    *,
    utf8: bool = False,
    names_by_resource_id: bool = False,
) -> bytes:
    # Bei names_by_resource_id fehlen die Attributnamen (leere Strings) – wie bei manchen
    # Werkzeugen; dann gilt die Ressourcen-ID aus der Resource-Map.
    vc_name = "" if names_by_resource_id else "versionCode"
    vn_name = "" if names_by_resource_id else "versionName"
    strings = [
        vc_name,
        vn_name,
        "package",
        "manifest",
        package,
        version_name,
        "android",
        ANDROID_NS,
    ]
    pool = _string_pool(strings, utf8)
    resmap = struct.pack("<HHI", 0x0180, 8, 16) + struct.pack("<II", 0x0101021B, 0x0101021C)
    none = 0xFFFFFFFF
    ns = 7

    def attr(name: int, raw: int, dtype: int, data: int, attr_ns: int = ns) -> bytes:
        return struct.pack("<IIIHBBI", attr_ns, name, raw, 8, 0, dtype, data)

    attrs = (
        attr(0, none, 0x10, version_code) + attr(1, 5, 0x03, 5) + attr(2, 4, 0x03, 4, attr_ns=none)
    )
    ext = struct.pack("<IIHHHHHH", none, 3, 20, 20, 3, 0, 0, 0)
    body = struct.pack("<II", 1, none) + ext + attrs
    element = struct.pack("<HHI", 0x0102, 16, 8 + len(body)) + body
    end = struct.pack("<HHI", 0x0103, 16, 24) + struct.pack("<IIII", 1, none, none, 3)
    content = pool + resmap + element + end
    return struct.pack("<HHI", 0x0003, 8, 8 + len(content)) + content


def _sig_block(cert: bytes, block_id: int = 0x7109871A) -> bytes:
    signed_data = _lp(_lp(b"digest")) + _lp(_lp(cert)) + _lp(b"")
    signer = _lp(signed_data) + _lp(_lp(b"signature")) + _lp(b"public-key")
    value = _lp(_lp(signer))
    pair = struct.pack("<QI", 4 + len(value), block_id) + value
    size = len(pair) + 8 + 16
    return struct.pack("<Q", size) + pair + struct.pack("<Q", size) + b"APK Sig Block 42"


def build_apk(
    package: str = "de.saanmi.app",
    version_name: str = "0.11.0",
    version_code: int = 1100,
    cert: bytes | None = b"zertifikat-familie",
    padding: int = 0,
    **manifest_kwargs: bool,
) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as zf:
        zf.writestr(
            "AndroidManifest.xml",
            manifest_axml(package, version_name, version_code, **manifest_kwargs),
        )
        zf.writestr("classes.dex", b"dex\n035\0" + b"\0" * 64)
        if padding:  # große APK für Upload-Tests über Caddy
            zf.writestr("assets/fuellung.bin", b"\0" * padding)
    data = buf.getvalue()
    if cert is None:
        return data
    eocd = data.rfind(b"PK\x05\x06")
    cd_offset = struct.unpack_from("<I", data, eocd + 16)[0]
    block = _sig_block(cert)
    data = data[:cd_offset] + block + data[cd_offset:]
    eocd += len(block)
    return data[: eocd + 16] + struct.pack("<I", cd_offset + len(block)) + data[eocd + 20 :]
