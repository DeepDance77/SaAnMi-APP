"""Hintergrunddienst: Erinnerungen erzeugen, Push-Nachrichten senden, Quittungen prüfen.

Start im Docker-Betrieb als eigener Dienst `worker`:
    python -m app.worker            (Dauerbetrieb, alle 30 Sekunden)
    python -m app.worker --once     (ein Durchlauf, z. B. für Tests)

Zustellung über den kostenlosen Expo Push Service, der an Apple (APNs) und
Google (FCM) weiterleitet. Statuswerte werden ehrlich geführt: Eine Meldung
gilt erst als "delivered_to_provider", wenn Expo eine positive Quittung liefert.
"""

import argparse
import json
import logging
import signal
import time
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.timeutil import berlin_label, occurrences
from app.db.session import _session_factory
from app.models.system import AppMeta
from app.modules.calendar.models import CalendarEvent
from app.modules.notifications.models import Device, Notification, NotificationDelivery
from app.modules.notifications.service import notify
from app.modules.tasks.models import Task

log = logging.getLogger("saanmi.worker")

MAX_ATTEMPTS = 5
RECEIPT_DELAY = timedelta(minutes=15)  # Empfehlung von Expo
RECEIPT_GIVE_UP = timedelta(hours=24)
BATCH = 100


def _minutes_label(m: int) -> str:
    if m == 0:
        return "jetzt"
    if m % 1440 == 0:
        d = m // 1440
        return f"in {d} Tag{'en' if d > 1 else ''}"
    if m % 60 == 0:
        h = m // 60
        return f"in {h} Stunde{'n' if h > 1 else ''}"
    return f"in {m} Minuten"


# ------------------------------------------------------------------ Erinnerungen


def generate_reminders(db: Session, now: datetime, lookback: timedelta) -> int:
    """Erzeugt fällige Termin- und Aufgabenerinnerungen. Doppelte verhindert dedupe_key."""
    created = 0
    since = now - lookback

    events = db.scalars(
        select(CalendarEvent).where(
            func.cardinality(CalendarEvent.reminder_minutes) > 0,
            (CalendarEvent.recurrence.is_not(None)) | (CalendarEvent.start_at >= since),
        )
    )
    for e in events:
        max_m = max(e.reminder_minutes)
        window_end = now + timedelta(minutes=max_m) + timedelta(seconds=1)
        for occ_start, _ in occurrences(
            e.start_at, e.end_at, e.recurrence, e.exdates or [], since, window_end
        ):
            if occ_start < since:
                continue  # Termin liegt schon zu lange zurück
            for m in e.reminder_minutes:
                remind_at = occ_start - timedelta(minutes=m)
                if not (since < remind_at <= now):
                    continue
                recipients = e.participant_ids or ([e.created_by] if e.created_by else [])
                created += notify(
                    db,
                    family_id=e.family_id,
                    recipients=recipients,
                    type="event_reminder",
                    title=f"Erinnerung: {e.title}",
                    body=f"{berlin_label(occ_start, e.all_day)} ({_minutes_label(m)})",
                    data={
                        "kind": "event",
                        "event_id": str(e.id),
                        "occurrence": occ_start.isoformat(),
                    },
                    dedupe_key=f"event_reminder:{e.id}:{occ_start.isoformat()}:{m}",
                )

    tasks = db.scalars(
        select(Task).where(
            Task.status == "open",
            Task.due_at.is_not(None),
            Task.due_at >= since,
            Task.due_at <= now + timedelta(days=28, seconds=1),
        )
    )
    for t in tasks:
        recipients = t.assignee_ids or ([t.created_by] if t.created_by else [])
        if since < t.due_at <= now:
            created += notify(
                db,
                family_id=t.family_id,
                recipients=recipients,
                type="task_due",
                title=f"Aufgabe fällig: {t.title}",
                body=berlin_label(t.due_at),
                data={"kind": "task", "task_id": str(t.id)},
                dedupe_key=f"task_due:{t.id}:{t.due_at.isoformat()}",
            )
        for m in t.reminder_minutes or []:
            remind_at = t.due_at - timedelta(minutes=m)
            if since < remind_at <= now and m > 0:
                created += notify(
                    db,
                    family_id=t.family_id,
                    recipients=recipients,
                    type="task_reminder",
                    title=f"Erinnerung: {t.title}",
                    body=f"Fällig {berlin_label(t.due_at)} ({_minutes_label(m)})",
                    data={"kind": "task", "task_id": str(t.id)},
                    dedupe_key=f"task_reminder:{t.id}:{t.due_at.isoformat()}:{m}",
                )
    db.commit()
    return created


# ------------------------------------------------------------------ Versand


def _headers() -> dict[str, str]:
    h = {"Accept": "application/json", "Content-Type": "application/json"}
    token = get_settings().expo_access_token
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def _disable_device(device: Device, reason: str, now: datetime) -> None:
    if device.disabled_at is None:
        device.disabled_at = now
        device.disabled_reason = reason[:100]


def _retry_or_fail(d: NotificationDelivery, error: str, now: datetime) -> None:
    d.updated_at = now
    d.attempts += 1
    d.error = error[:300]
    if d.attempts >= MAX_ATTEMPTS:
        d.status = "failed"
    else:
        d.next_attempt_at = now + timedelta(minutes=2**d.attempts)  # 2, 4, 8, 16 Minuten


def send_queued(db: Session, client: httpx.Client, now: datetime) -> int:
    """Übergibt wartende Meldungen an den Expo Push Service. Liefert die Zahl angenommener."""
    rows = db.execute(
        select(NotificationDelivery, Notification, Device)
        .join(Notification, Notification.id == NotificationDelivery.notification_id)
        .join(Device, Device.id == NotificationDelivery.device_id)
        .where(NotificationDelivery.status == "queued", NotificationDelivery.next_attempt_at <= now)
        .order_by(NotificationDelivery.next_attempt_at)
        .limit(BATCH)
        .with_for_update(of=NotificationDelivery, skip_locked=True)
    ).all()
    if not rows:
        return 0
    sendable = []
    accepted = 0
    for d, n, dev in rows:
        if dev.disabled_at is not None:
            d.status = "failed"
            d.error = "Gerät deaktiviert"
        elif dev.platform == "web":
            accepted += _send_web(d, n, dev, now)
        else:
            sendable.append((d, n, dev))
    if sendable:
        messages = [
            {
                "to": dev.push_token,
                "title": n.title,
                "body": n.body or "",
                "data": {**n.data, "notification_id": str(n.id)},
                "sound": "default",
                "priority": "high",
                "channelId": "default",  # Android-Kanal aus der App (wichtig: hohe Priorität)
            }
            for d, n, dev in sendable
        ]
        try:
            resp = client.post(
                get_settings().expo_push_url, json=messages, headers=_headers(), timeout=20
            )
            resp.raise_for_status()
            tickets = resp.json().get("data", [])
            if len(tickets) != len(sendable):
                raise ValueError("Antwort des Push-Dienstes passt nicht zur Anfrage")
        except (httpx.HTTPError, ValueError) as e:
            for d, _, _ in sendable:
                _retry_or_fail(d, f"Push-Dienst nicht erreichbar: {type(e).__name__}", now)
            db.commit()
            log.warning("Expo Push nicht erreichbar: %s", e)
            return 0
        for (d, _, dev), ticket in zip(sendable, tickets, strict=True):
            d.updated_at = now  # Zeitpunkt der Übergabe (Grundlage für die Quittungsabfrage)
            if ticket.get("status") == "ok" and ticket.get("id"):
                d.status = "sent_to_provider"
                d.provider_ticket_id = ticket["id"]
                d.attempts += 1
                d.error = None
                accepted += 1
            else:
                code = (ticket.get("details") or {}).get("error") or "Unbekannter Fehler"
                if code == "DeviceNotRegistered":
                    d.status = "failed"
                    d.error = "Gerät nicht mehr registriert"
                    _disable_device(dev, "DeviceNotRegistered", now)
                elif code in ("MessageTooBig", "InvalidCredentials"):
                    d.status = "failed"
                    d.error = code
                else:
                    _retry_or_fail(d, code, now)
    db.commit()
    return accepted


def web_push(endpoint: str, keys: dict, payload: str, ttl: int) -> int:
    """Schickt eine verschlüsselte Web-Push-Nachricht (RFC 8030/8291, VAPID).
    Liefert den HTTP-Status des Push-Dienstes. Eigene Funktion, damit Tests sie ersetzen können."""
    from pywebpush import WebPushException, webpush

    s = get_settings()
    try:
        resp = webpush(
            subscription_info={"endpoint": endpoint, "keys": keys},
            data=payload,
            vapid_private_key=s.vapid_private_key,
            vapid_claims={"sub": s.vapid_subject},
            ttl=ttl,
            timeout=20,
        )
        return resp.status_code
    except WebPushException as e:
        if e.response is not None:
            return e.response.status_code
        raise


def _send_web(d: NotificationDelivery, n: Notification, dev: Device, now: datetime) -> int:
    """Web-Push an einen Browser. 201 heißt: vom Push-Dienst (z. B. Apple) angenommen –
    das entspricht „an den Anbieter übergeben“, nicht „auf dem Gerät angezeigt“."""
    if not get_settings().web_push_enabled:
        d.status = "failed"
        d.error = "Web-Push auf dem Server nicht eingerichtet"
        return 0
    payload = json.dumps(
        {
            "title": n.title,
            "body": n.body or "",
            "data": {**n.data, "notification_id": str(n.id)},
        },
        ensure_ascii=False,
    )
    d.updated_at = now
    try:
        status = web_push(dev.push_token, dev.web_push_keys or {}, payload, ttl=24 * 3600)
    except Exception as e:  # noqa: BLE001 – Netzwerkfehler o. Ä.: später erneut
        _retry_or_fail(d, f"Web-Push nicht erreichbar: {type(e).__name__}", now)
        return 0
    if status in (200, 201, 202):
        d.status = "delivered_to_provider"
        d.attempts += 1
        d.error = None
        return 1
    if status in (404, 410):
        # Abo abgelaufen oder im Browser widerrufen
        d.status = "failed"
        d.error = "Browser-Abo nicht mehr gültig"
        _disable_device(dev, "WebPushGone", now)
        return 0
    if status in (400, 403, 413):
        d.status = "failed"
        d.error = f"Push-Dienst lehnt ab (HTTP {status})"
        return 0
    _retry_or_fail(d, f"Push-Dienst antwortet HTTP {status}", now)
    return 0


def check_receipts(db: Session, client: httpx.Client, now: datetime) -> int:
    """Holt Quittungen für übergebene Meldungen ab. Liefert die Zahl bestätigter."""
    pending = db.scalars(
        select(NotificationDelivery)
        .where(
            NotificationDelivery.status == "sent_to_provider",
            NotificationDelivery.updated_at <= now - RECEIPT_DELAY,
        )
        .limit(1000)
    ).all()
    if not pending:
        return 0
    by_ticket = {d.provider_ticket_id: d for d in pending if d.provider_ticket_id}
    if not by_ticket:
        return 0
    try:
        resp = client.post(
            get_settings().expo_receipts_url,
            json={"ids": list(by_ticket)},
            headers=_headers(),
            timeout=20,
        )
        resp.raise_for_status()
        receipts = resp.json().get("data", {})
    except (httpx.HTTPError, ValueError) as e:
        log.warning("Quittungen nicht abrufbar: %s", e)
        return 0
    confirmed = 0
    for ticket_id, d in by_ticket.items():
        r = receipts.get(ticket_id)
        if r is None:
            if d.updated_at <= now - RECEIPT_GIVE_UP:
                d.status = "failed"
                d.error = "Keine Quittung vom Push-Dienst erhalten"
                d.updated_at = now
            continue
        d.updated_at = now
        if r.get("status") == "ok":
            d.status = "delivered_to_provider"
            confirmed += 1
        else:
            code = (r.get("details") or {}).get("error") or r.get("message") or "Unbekannter Fehler"
            d.status = "failed"
            d.error = str(code)[:300]
            if code == "DeviceNotRegistered":
                dev = db.get(Device, d.device_id)
                if dev is not None:
                    _disable_device(dev, "DeviceNotRegistered", now)
    db.commit()
    return confirmed


def heartbeat(db: Session, now: datetime) -> None:
    stmt = insert(AppMeta).values(key="worker_heartbeat", value=now.isoformat())
    db.execute(
        stmt.on_conflict_do_update(
            index_elements=["key"], set_={"value": stmt.excluded.value, "updated_at": now}
        )
    )
    db.commit()


def healthcheck(max_age: timedelta = timedelta(minutes=2)) -> int:
    """0 = gesund (Lebenszeichen jünger als max_age), 1 = ungesund."""
    db = _session_factory()()
    try:
        meta = db.get(AppMeta, "worker_heartbeat")
        if meta is None:
            return 1
        return 0 if datetime.now(UTC) - datetime.fromisoformat(meta.value) <= max_age else 1
    except Exception:  # noqa: BLE001
        return 1
    finally:
        db.close()


def locator_maintenance(db: Session, now: datetime) -> int:
    """Family Locator: abgelaufene Pausen/Befristungen nachziehen, Verlauf nach Frist löschen."""
    from app.modules.locator import service as locator

    # Auch bei abgeschalteter Familienkarte: Verlauf nach Frist löschen (Datensparsamkeit)
    changed = locator.normalize_settings(db, now) + locator.purge_history(db, now)
    db.commit()
    return changed


def expire_messages(db: Session, now: datetime) -> int:
    """Chat: Nachrichten nach Frist (Standard 72 h) endgültig löschen – samt alten Anhängen
    (Dateien) und den Nachrichten-Benachrichtigungen (enthalten eine Textvorschau)."""
    from sqlalchemy import delete

    from app.core import files
    from app.modules.messages.models import Message, MessageAttachment
    from app.modules.messages.router import message_cutoff
    from app.modules.notifications.models import Notification

    cutoff = message_cutoff(now)
    paths = list(
        db.scalars(
            select(MessageAttachment.file_path)
            .join(Message, Message.id == MessageAttachment.message_id)
            .where(Message.created_at < cutoff)
        )
    )
    n = db.execute(delete(Message).where(Message.created_at < cutoff)).rowcount or 0
    n += (
        db.execute(
            delete(Notification).where(
                Notification.type == "message", Notification.created_at < cutoff
            )
        ).rowcount
        or 0
    )
    db.commit()
    for p in paths:  # erst nach dem Commit: Datei weg = Eintrag sicher weg
        files.delete(p)
    return n


def shopping_reminders(db: Session, now: datetime) -> int:
    """Einkaufs-Erinnerungen (0.17.0): fällige einmal verschicken – mit dem, was offen ist.

    Ist nichts mehr offen, entfällt die Meldung (kein Lärm). Mehr als 12 Stunden verpasste
    Erinnerungen (Worker war aus) werden still erledigt statt verspätet gemeldet.
    """
    from app.modules.shopping.models import ShoppingItem, ShoppingList, ShoppingReminder

    created = 0
    due = db.scalars(
        select(ShoppingReminder).where(
            ShoppingReminder.sent_at.is_(None), ShoppingReminder.remind_at <= now
        )
    ).all()
    for r in due:
        r.sent_at = now
        if r.remind_at < now - timedelta(hours=12):
            continue
        names = list(
            db.scalars(
                select(ShoppingItem.name)
                .join(ShoppingList, ShoppingList.id == ShoppingItem.list_id)
                .where(ShoppingList.family_id == r.family_id, ShoppingItem.checked.is_(False))
                .order_by(ShoppingItem.created_at)
            )
        )
        if not names:
            continue
        preview = ", ".join(names[:5]) + (
            f" und {len(names) - 5} weitere" if len(names) > 5 else ""
        )
        created += notify(
            db,
            family_id=r.family_id,
            recipients=r.recipient_ids,
            type="shopping_reminder",
            title=f"Einkaufen: {len(names)} Artikel offen",
            body=preview,
            data={"kind": "shopping"},
            dedupe_key=f"shopping_reminder:{r.id}",
        )
    db.commit()
    return created


def budget_recurring(db: Session, now: datetime) -> int:
    """Haushaltsbudget: fällige Daueraufträge buchen (Stichtag in Berliner Zeit)."""
    from app.modules.budget import service as budget

    created = budget.book_recurring(db, budget.berlin_today(now))
    db.commit()
    return created


def run_once(client: httpx.Client, now: datetime | None = None) -> dict[str, int]:
    now = now or datetime.now(UTC)
    lookback = timedelta(minutes=get_settings().worker_lookback_minutes)
    db = _session_factory()()
    try:
        result = {
            "reminders": generate_reminders(db, now, lookback),
            "shopping": shopping_reminders(db, now),
            "sent": send_queued(db, client, now),
            "confirmed": check_receipts(db, client, now),
            "locator": locator_maintenance(db, now),
            "budget": budget_recurring(db, now) if get_settings().budget_enabled else 0,
            "chat_expired": expire_messages(db, now),
        }
        heartbeat(db, now)
        return result
    finally:
        db.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.worker")
    parser.add_argument("--once", action="store_true", help="nur ein Durchlauf")
    parser.add_argument(
        "--healthcheck",
        action="store_true",
        help="Docker-Gesundheitsprüfung: Lebenszeichen aktuell?",
    )
    args = parser.parse_args(argv)
    if args.healthcheck:
        return healthcheck()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    stop = {"flag": False}

    def _stop(*_):
        stop["flag"] = True

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)
    interval = get_settings().worker_interval_seconds
    with httpx.Client() as client:
        while True:
            try:
                result = run_once(client)
                if any(result.values()):
                    log.info("Durchlauf: %s", result)
            except Exception:  # noqa: BLE001 – Dienst soll weiterlaufen
                log.exception("Fehler im Durchlauf")
            if args.once or stop["flag"]:
                return 0
            for _ in range(interval):
                if stop["flag"]:
                    return 0
                time.sleep(1)


if __name__ == "__main__":
    raise SystemExit(main())
