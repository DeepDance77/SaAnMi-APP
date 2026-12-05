"""Verwaltungsbefehle für den Server (Kommandozeile).

Ersteinrichtung des ersten Administrators – es gibt bewusst KEINE offene
Registrierung im Internet:

    docker compose exec api python -m app.cli create-admin \
        --family-name "Familie Muster" --username andreas \
        --email andreas@example.de --first-name Andreas --last-name Muster

Notfall, falls ein Administrator sein Passwort vergessen hat:

    docker compose exec api python -m app.cli reset-password --username andreas

Das Passwort wird verdeckt abgefragt (oder für Automatisierung aus der
Umgebungsvariable SAANMI_NEW_PASSWORD gelesen) und nie auf dem Bildschirm angezeigt.
"""

import argparse
import getpass
import os
import sys

from sqlalchemy import select

from app.db.session import _session_factory
from app.modules.auth.audit import log_event
from app.modules.users import service
from app.modules.users.models import Family
from app.modules.users.schemas import UserCreate, check_password
from app.modules.users.service import ServiceError


def _read_password() -> str:
    env = os.environ.get("SAANMI_NEW_PASSWORD")
    if env:
        return check_password(env)
    first = getpass.getpass("Neues Passwort: ")
    second = getpass.getpass("Passwort wiederholen: ")
    if first != second:
        raise ValueError("Die Passwörter stimmen nicht überein.")
    return check_password(first)


def create_admin(args: argparse.Namespace) -> int:
    db = _session_factory()()
    try:
        family = db.scalar(select(Family).order_by(Family.created_at))
        if family is None:
            family = service.create_family(db, args.family_name or "Familie")
            print(f"Familie angelegt: {family.name}")
        data = UserCreate(
            username=args.username,
            email=args.email,
            first_name=args.first_name,
            last_name=args.last_name,
            role="admin",
            password=_read_password(),
        )
        user = service.create_user(db, family_id=family.id, **data.model_dump())
        log_event(db, "user_created", user_id=user.id, role="admin", via="cli")
        db.commit()
        print(f"Administrator angelegt: {user.username} ({user.email})")
        return 0
    finally:
        db.close()


def reset_password(args: argparse.Namespace) -> int:
    db = _session_factory()()
    try:
        user = service.find_by_login(db, args.username)
        if user is None:
            print("Benutzer nicht gefunden.", file=sys.stderr)
            return 1
        service.set_password(db, user, _read_password())
        n = service.revoke_sessions(db, user.id, "cli_password_reset")
        log_event(db, "admin_password_reset", user_id=user.id, via="cli", revoked_sessions=n)
        db.commit()
        print(f"Passwort für {user.username} gesetzt, Konto entsperrt, {n} Sitzung(en) beendet.")
        return 0
    finally:
        db.close()


def vapid_keys(_args: argparse.Namespace) -> int:
    """Erzeugt ein VAPID-Schlüsselpaar für Web-Push (P-256). Kostenlos, einmalig nötig.
    Der private Schlüssel gehört NUR in die .env auf dem Server, nie ins Repository."""
    import base64

    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    def b64(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).rstrip(b"=").decode()

    key = ec.generate_private_key(ec.SECP256R1())
    private_raw = key.private_numbers().private_value.to_bytes(32, "big")
    public_raw = key.public_key().public_bytes(
        serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint
    )
    print("# In die .env auf dem Server eintragen (nicht ins Repository!):")
    print(f"VAPID_PUBLIC_KEY={b64(public_raw)}")
    print(f"VAPID_PRIVATE_KEY={b64(private_raw)}")
    print("VAPID_SUBJECT=mailto:deine-adresse@example.de")
    return 0


def locator_delete_data(args: argparse.Namespace) -> int:
    """Alle gespeicherten Standortdaten der (entfernten) Familienkarte endgültig löschen."""
    from sqlalchemy import delete

    from app.modules.locator import models as m

    tables = [
        m.LocationNotification,
        m.GeofenceEvent,
        m.GeofenceState,
        m.PlaceRule,
        m.FamilyPlace,
        m.LocationHistory,
        m.LocationUpdate,
        m.LocationShare,
        m.LocationSettings,
    ]
    if not args.yes:
        print("Löscht ALLE Standorte, Verläufe, Favoritenorte und Freigaben der Familienkarte.")
        if input("Zum Bestätigen JA eingeben: ").strip() != "JA":
            print("Abgebrochen – nichts gelöscht.")
            return 1
    db = _session_factory()()
    try:
        total = 0
        for model in tables:
            n = db.execute(delete(model)).rowcount or 0
            print(f"{model.__tablename__}: {n} gelöscht")
            total += n
        db.commit()
        print(f"Fertig: {total} Einträge gelöscht.")
        return 0
    finally:
        db.close()


MODULE_LABELS = {
    "documents": "ALLE Dokumente samt Dateien",
    "gallery": "ALLE Alben, Fotos (samt Dateien), Kommentare und Favoriten",
    "budget": "ALLE Haushaltsbücher mit Buchungen, Kategorien, Daueraufträgen",
}


def delete_module_data(args: argparse.Namespace) -> int:
    """Daten eines aus der App entfernten Bereichs endgültig löschen (seit 0.14.0)."""
    from sqlalchemy import delete

    from app.core import files

    module = args.module
    if not args.yes:
        print(f"Löscht {MODULE_LABELS[module]} – endgültig.")
        if input("Zum Bestätigen JA eingeben: ").strip() != "JA":
            print("Abgebrochen – nichts gelöscht.")
            return 1
    db = _session_factory()()
    try:
        paths: list[str] = []
        if module == "documents":
            from app.modules.documents.models import Document

            for doc in db.scalars(select(Document)):
                paths += [p for p in (doc.file_path, doc.thumb_path) if p]
            n = db.execute(delete(Document)).rowcount or 0  # Freigaben/Personen: CASCADE
            label = "Dokumente"
        elif module == "gallery":
            from app.modules.gallery.models import Album, Photo

            for photo in db.scalars(select(Photo)):
                paths += [p for p in (photo.file_path, photo.thumb_path) if p]
            n = db.execute(delete(Album)).rowcount or 0  # Fotos, Kommentare …: CASCADE
            label = "Alben"
        else:
            from app.modules.budget.models import BudgetBook

            n = db.execute(delete(BudgetBook)).rowcount or 0  # alles Weitere: CASCADE
            label = "Haushaltsbücher"
        db.commit()
        for p in paths:  # erst nach dem Commit
            files.delete(p)
        print(f"Fertig: {n} {label} gelöscht, {len(paths)} Dateien entfernt.")
        return 0
    finally:
        db.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="SaAnMi APP Verwaltung")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser(
        "create-admin", help="Administrator anlegen (legt bei Bedarf die Familie an)"
    )
    p.add_argument("--family-name", default=None)
    p.add_argument("--username", required=True)
    p.add_argument("--email", required=True)
    p.add_argument("--first-name", required=True)
    p.add_argument("--last-name", required=True)
    p.set_defaults(func=create_admin)

    r = sub.add_parser("reset-password", help="Passwort neu setzen und Konto entsperren")
    r.add_argument("--username", required=True, help="Benutzername oder E-Mail")
    r.set_defaults(func=reset_password)

    v = sub.add_parser("vapid-keys", help="Schlüsselpaar für Web-Push erzeugen")
    v.set_defaults(func=vapid_keys)

    ld = sub.add_parser(
        "locator-delete-data",
        help="Gespeicherte Standortdaten der entfernten Familienkarte endgültig löschen",
    )
    ld.add_argument("--yes", action="store_true", help="ohne Rückfrage")
    ld.set_defaults(func=locator_delete_data)

    md = sub.add_parser(
        "delete-module-data",
        help="Daten eines entfernten Bereichs (documents, gallery, budget) endgültig löschen",
    )
    md.add_argument("module", choices=sorted(MODULE_LABELS))
    md.add_argument("--yes", action="store_true", help="ohne Rückfrage")
    md.set_defaults(func=delete_module_data)

    args = parser.parse_args(argv)
    try:
        return args.func(args)
    except (ValueError, ServiceError) as e:
        msg = getattr(e, "message", None) or str(e)
        print(f"Fehler: {msg}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
