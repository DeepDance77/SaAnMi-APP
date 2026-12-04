"""Android-App zum Herunterladen: APK-Prüfung, Upload nur für Admins, signierte Links."""

import hashlib
import time
from pathlib import Path

import pytest

from app.core.apk import ApkError, inspect_apk, parse_manifest
from tests.apk_factory import build_apk, manifest_axml

# ------------------------------------------------------------------ APK-Prüfung (ohne Datenbank)


@pytest.mark.parametrize(
    "kwargs",
    [
        {},
        {"utf8": True},
        {"names_by_resource_id": True},
        {"utf8": True, "names_by_resource_id": True},
    ],
)
def test_manifest_wird_gelesen(kwargs):
    attrs = parse_manifest(manifest_axml("de.saanmi.app", "1.2.3", 10203, **kwargs))
    assert attrs["package"] == "de.saanmi.app"
    assert attrs["versionName"] == "1.2.3"
    assert attrs["versionCode"] == 10203


def test_apk_version_und_fingerabdruck(tmp_path):
    p = tmp_path / "a.apk"
    p.write_bytes(build_apk(version_name="0.11.0", version_code=1100, cert=b"mein-zertifikat"))
    info = inspect_apk(p)
    assert (info.package, info.version_name, info.version_code) == ("de.saanmi.app", "0.11.0", 1100)
    assert info.signer_sha256 == hashlib.sha256(b"mein-zertifikat").hexdigest()


@pytest.mark.parametrize(
    ("data", "text"),
    [
        (b"kein zip", "kein gültiges ZIP"),
        (build_apk(cert=None), r"nicht \(mit Signaturschema"),
        (b"PK\x05\x06" + b"\0" * 18, "fehlt AndroidManifest"),  # leeres ZIP
    ],
)
def test_ungueltige_dateien_werden_abgelehnt(tmp_path, data, text):
    p = tmp_path / "x.apk"
    p.write_bytes(data)
    with pytest.raises(ApkError, match=text):
        inspect_apk(p)


def test_beschaedigtes_manifest(tmp_path):
    with pytest.raises(ApkError):
        parse_manifest(b"\x03\x00\x08\x00\xff\xff\x00\x00" + b"\x01" * 40)
    with pytest.raises(ApkError, match="Binärformat"):
        parse_manifest(b"<manifest/>")


# ------------------------------------------------------------------ API


def _upload(client, headers, data: bytes, name: str = "app.apk"):
    return client.post(
        "/api/v1/app/android",
        headers=headers,
        files={"file": (name, data, "application/vnd.android.package-archive")},
    )


def test_upload_nur_admin_und_aktuelle_version_fuer_alle(client, make_user, login, db_ready):
    make_user("admin", "andreas")
    make_user("adult", "sabine")
    make_user("child", "mia")
    admin, _ = login("andreas")
    adult, _ = login("sabine")
    child, _ = login("mia")

    assert client.get("/api/v1/app/android").status_code == 401
    r = client.get("/api/v1/app/android", headers=child)
    assert r.status_code == 404 and "noch keine" in r.json()["detail"]

    apk = build_apk(version_name="0.11.0", version_code=1100)
    assert _upload(client, adult, apk).status_code == 403
    r = _upload(client, admin, apk)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["version"] == "0.11.0" and body["version_code"] == 1100
    assert body["size_bytes"] == len(apk)
    assert body["sha256"] == hashlib.sha256(apk).hexdigest()

    # Jedes Familienmitglied sieht die Version (auch Kinder und Gäste brauchen die App)
    r = client.get("/api/v1/app/android", headers=child)
    assert r.status_code == 200 and r.json()["version_code"] == 1100


def test_upload_prueft_paket_schluessel_und_version(client, make_user, login, db_ready):
    from app.core.config import get_settings

    make_user("admin", "andreas")
    admin, _ = login("andreas")
    assert _upload(client, admin, build_apk(version_code=1100)).status_code == 201
    folder = Path(get_settings().upload_dir) / "app-releases"
    first_files = {p.name for p in folder.glob("*.apk")}
    assert len(first_files) == 1

    r = _upload(client, admin, build_apk(package="com.fremd.app", version_code=1200))
    assert r.status_code == 422 and "nicht die SaAnMi APP" in r.json()["detail"]

    r = _upload(client, admin, build_apk(version_code=1200, cert=b"anderer-schluessel"))
    assert r.status_code == 409 and "anderen Schlüssel" in r.json()["detail"]

    r = _upload(client, admin, build_apk(version_name="0.10.9", version_code=1009))
    assert r.status_code == 409 and "älter" in r.json()["detail"]

    assert _upload(client, admin, b"PK kaputt").status_code == 422
    assert _upload(client, admin, b"").status_code == 422

    # Neue Version ersetzt die alte Datei; keine Reste von abgelehnten Uploads
    r = _upload(client, admin, build_apk(version_name="0.12.0", version_code=1200))
    assert r.status_code == 201
    names = {p.name for p in folder.iterdir()}
    assert len([n for n in names if n.endswith(".apk")]) == 1
    assert not first_files & names
    assert not [n for n in names if n.startswith(".")]
    assert client.get("/api/v1/app/android", headers=admin).json()["version"] == "0.12.0"


def test_download_nur_mit_gueltigem_kurzlebigem_link(client, make_user, login, db_ready):
    from app.modules.appupdate import router as mod

    make_user("admin", "andreas")
    make_user("guest", "oma")
    admin, _ = login("andreas")
    guest, _ = login("oma")
    apk = build_apk(version_name="0.11.0", version_code=1100)

    assert client.post("/api/v1/app/android/link").status_code == 401
    assert client.post("/api/v1/app/android/link", headers=guest).status_code == 404
    assert _upload(client, admin, apk).status_code == 201

    link = client.post("/api/v1/app/android/link", headers=guest).json()
    assert link["url"].startswith("/v1/app/android/download/")
    url = "/api" + link["url"]
    r = client.get(url)  # ohne Anmeldung – der Link selbst ist der Schlüssel
    assert r.status_code == 200
    assert r.content == apk
    assert r.headers["content-type"] == "application/vnd.android.package-archive"
    assert 'filename="SaAnMi-APP-0.11.0.apk"' in r.headers["content-disposition"]
    assert "no-store" in r.headers["cache-control"]

    code, exp, sig = url.rsplit("/", 1)[1].split(".")
    bad = [
        f"{code}.{exp}.{sig[:-2]}xx",  # verfälschte Signatur
        f"{code}.{int(exp) + 3600}.{sig}",  # verlängert
        f"{int(code) + 1}.{exp}.{sig}",  # andere Version
        "quatsch",
    ]
    past = int(time.time()) - 1
    bad.append(f"{code}.{past}.{mod._sign(f'{code}.{past}')}")  # abgelaufen
    for token in bad:
        assert client.get(f"/api/v1/app/android/download/{token}").status_code == 404, token

    # Nach einem Update gilt ein alter Link nicht mehr
    assert (
        _upload(client, admin, build_apk(version_name="0.12.0", version_code=1200)).status_code
        == 201
    )
    assert client.get(url).status_code == 404


def test_download_ist_ratenbegrenzt(client, db_ready):
    for _ in range(20):
        assert client.get("/api/v1/app/android/download/x.1.y").status_code == 404
    assert client.get("/api/v1/app/android/download/x.1.y").status_code == 429
