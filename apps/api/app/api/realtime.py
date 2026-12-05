"""WebSocket für Echtzeitfunktionen (Einkaufslisten, Nachrichten; später Standorte).

Ablauf (Protokoll 2):
1. Client verbindet sich mit /api/v1/ws
2. Erste Nachricht innerhalb von 5 Sekunden: {"type": "auth", "token": "<Access-Token>"}
   (Token bewusst nicht in der URL, damit es nicht in Server-Logs landet)
3. Server antwortet {"type": "welcome", "protocol": 2, "user_id": "..."}
4. Danach: "ping" -> {"type": "pong"}; der Server schickt Ereignisse wie
   {"type": "shopping", "list_id": "...", "action": "item_added"}
   {"type": "message", "conversation_id": "...", "message_id": "..."}

Seit Protokoll 3 (0.13.0, Live-Chat) darf der Client senden:
   {"type": "presence", "active": true|false}   App im Vordergrund / im Hintergrund
   {"type": "typing", "conversation_id": "..."} „schreibt …“ (höchstens alle 2 s)
und erhält:
   {"type": "presence", "user_id": "...", "online": bool, "last_seen_at": "..."|null}
       an alle mit users:read – nur für Mitglieder, die „Online-Status zeigen“ eingeschaltet haben
   {"type": "typing", "conversation_id": "...", "user_id": "..."}
       nur an die anderen Mitglieder der Unterhaltung
Online ist, wer mindestens eine Verbindung mit App im Vordergrund hat.

Ein Client erhält nur Ereignisse, die er auch über die REST-API lesen dürfte:
Einkaufsereignisse nur mit shopping:read, Nachrichten nur als Mitglied der Unterhaltung.
Ereignisse enthalten bewusst keine Inhalte – der Client lädt nach (mit Rechteprüfung).
"""

import asyncio
import json
import logging
import threading
import time
import uuid
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.session import _session_factory, get_db
from app.modules.auth.deps import CurrentUser, authenticate_token, require

router = APIRouter(tags=["realtime"])
log = logging.getLogger("saanmi.realtime")

PROTOCOL = 3
TYPING_MIN_INTERVAL = 2.0
MAX_MESSAGE_BYTES = 4096
AUTH_TIMEOUT_SECONDS = 5


@dataclass(eq=False)
class Connection:
    websocket: WebSocket
    user_id: uuid.UUID
    family_id: uuid.UUID
    readable_areas: set[str] = field(default_factory=set)
    loop: asyncio.AbstractEventLoop | None = None  # Event-Loop, in dem die Verbindung lebt
    active: bool = True  # App im Vordergrund
    show_online: bool = True  # Einstellung „Online-Status zeigen“
    last_typing: float = 0.0


class Hub:
    """Verwaltet offene Verbindungen; aus jedem Thread veröffentlichbar (Endpunkte im Threadpool).

    Hinweis: Ein Backend-Prozess (siehe ARCHITECTURE.md). Bei mehreren Prozessen müsste
    die Verteilung über PostgreSQL LISTEN/NOTIFY erfolgen.
    """

    def __init__(self) -> None:
        self._by_family: dict[uuid.UUID, set[Connection]] = {}
        self._lock = threading.Lock()
        self._loop: asyncio.AbstractEventLoop | None = None

    def add(self, conn: Connection) -> None:
        self._loop = conn.loop = asyncio.get_running_loop()
        with self._lock:
            before = self._online_locked(conn.family_id, conn.user_id)
            self._by_family.setdefault(conn.family_id, set()).add(conn)
        self._presence_changed(conn, before)

    def remove(self, conn: Connection) -> None:
        with self._lock:
            before = self._online_locked(conn.family_id, conn.user_id)
            conns = self._by_family.get(conn.family_id)
            if conns is not None:
                conns.discard(conn)
        self._presence_changed(conn, before)

    def set_active(self, conn: Connection, active: bool) -> None:
        with self._lock:
            before = self._online_locked(conn.family_id, conn.user_id)
            conn.active = active
        self._presence_changed(conn, before)

    def set_show_online(self, family_id: uuid.UUID, user_id: uuid.UUID, show: bool) -> None:
        """Einstellung geändert: sofort für alle sichtbar (oder unsichtbar) machen."""
        with self._lock:
            mine = [c for c in self._by_family.get(family_id, set()) if c.user_id == user_id]
            for c in mine:
                c.show_online = show
            online = self._online_locked(family_id, user_id)
        if online:
            self.publish(
                family_id,
                {"type": "presence", "user_id": str(user_id), "online": show, "last_seen_at": None},
                area="users",
                exclude_user=user_id,
            )

    def _online_locked(self, family_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        return any(c.user_id == user_id and c.active for c in self._by_family.get(family_id, set()))

    def is_online(self, family_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        with self._lock:
            return self._online_locked(family_id, user_id)

    def _presence_changed(self, conn: Connection, before: bool) -> None:
        after = self.is_online(conn.family_id, conn.user_id)
        if after == before:
            return
        now = datetime.now(UTC)
        if not after:
            _remember_last_seen(conn.user_id, now)
        if conn.show_online:
            self.publish(
                conn.family_id,
                {
                    "type": "presence",
                    "user_id": str(conn.user_id),
                    "online": after,
                    "last_seen_at": None if after else now.isoformat(),
                },
                area="users",
                exclude_user=conn.user_id,
            )

    def count(self) -> int:
        with self._lock:
            return sum(len(c) for c in self._by_family.values())

    def publish(
        self,
        family_id: uuid.UUID,
        message: dict,
        *,
        area: str | None = None,
        user_ids: Iterable[uuid.UUID] | None = None,
        exclude_user: uuid.UUID | None = None,
    ) -> None:
        """Ereignis an passende Verbindungen senden (aus jedem Thread aufrufbar)."""
        allowed_users = set(user_ids) if user_ids is not None else None
        with self._lock:
            targets = [
                c
                for c in self._by_family.get(family_id, set())
                if (area is None or area in c.readable_areas)
                and (allowed_users is None or c.user_id in allowed_users)
                and c.user_id != exclude_user
            ]
        if not targets:
            return
        payload = json.dumps(message, default=str)
        # Jede Verbindung im eigenen Event-Loop bedienen (im Betrieb ist das einer)
        by_loop: dict[asyncio.AbstractEventLoop, list[Connection]] = {}
        for c in targets:
            loop = c.loop or self._loop
            if loop is not None and not loop.is_closed():
                by_loop.setdefault(loop, []).append(c)

        def _sender(conns: list[Connection]):
            async def _send() -> None:
                for c in conns:
                    try:
                        await c.websocket.send_text(payload)
                    except Exception:  # noqa: BLE001 – Verbindung bereits geschlossen
                        with self._lock:
                            self._by_family.get(c.family_id, set()).discard(c)

            return _send()

        for loop, conns in by_loop.items():
            try:
                asyncio.run_coroutine_threadsafe(_sender(conns), loop)
            except RuntimeError:
                pass


hub = Hub()


def _remember_last_seen(user_id: uuid.UUID, at: datetime) -> None:
    """„Zuletzt online“ speichern (im Hintergrund, blockiert die Verbindung nicht)."""

    def _write() -> None:
        from app.modules.users.models import User

        db = _session_factory()()
        try:
            user = db.get(User, user_id)
            if user is not None:
                user.last_seen_at = at
                db.commit()
        except Exception:  # noqa: BLE001 – nur Komfort, darf den Betrieb nicht stören
            log.exception("last_seen_at konnte nicht gespeichert werden")
        finally:
            db.close()

    threading.Thread(target=_write, daemon=True).start()


def _check_token(token: str | None):
    db = _session_factory()()
    try:
        current = authenticate_token(db, token)
        if current is None:
            return None
        readable = {area for area, actions in current.permissions.items() if "read" in actions}
        show = (current.user.settings or {}).get("show_online", True) is not False
        return current.id, current.user.family_id, readable, show
    finally:
        db.close()


def _typing_recipients(conn: Connection, conv_id: uuid.UUID) -> list[uuid.UUID] | None:
    """Andere Mitglieder der Unterhaltung – None, wenn ich kein Mitglied bin."""
    from sqlalchemy import select

    from app.modules.messages.models import Conversation, ConversationMember

    db = _session_factory()()
    try:
        conv = db.get(Conversation, conv_id)
        if conv is None or conv.family_id != conn.family_id:
            return None
        members = list(
            db.scalars(
                select(ConversationMember.user_id).where(
                    ConversationMember.conversation_id == conv_id
                )
            )
        )
        if conn.user_id not in members:
            return None
        return [m for m in members if m != conn.user_id]
    finally:
        db.close()


async def _handle(conn: Connection, msg: dict) -> dict | None:
    """Nachricht vom Client verarbeiten; Rückgabe = Antwort an diesen Client (oder None)."""
    kind = msg.get("type")
    if kind == "presence" and isinstance(msg.get("active"), bool):
        hub.set_active(conn, msg["active"])
        return None
    if kind == "typing":
        if "messages" not in conn.readable_areas:
            return None
        try:
            conv_id = uuid.UUID(str(msg.get("conversation_id")))
        except ValueError:
            return None
        now = time.monotonic()
        if now - conn.last_typing < TYPING_MIN_INTERVAL:
            return None  # gedrosselt
        conn.last_typing = now
        recipients = await asyncio.to_thread(_typing_recipients, conn, conv_id)
        if recipients:
            hub.publish(
                conn.family_id,
                {"type": "typing", "conversation_id": str(conv_id), "user_id": str(conn.user_id)},
                user_ids=recipients,
            )
        return None
    return {"type": "error", "detail": "Unbekannter Befehl"}


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        raw = await asyncio.wait_for(websocket.receive_text(), AUTH_TIMEOUT_SECONDS)
        msg = json.loads(raw) if len(raw) <= MAX_MESSAGE_BYTES else {}
    except (TimeoutError, json.JSONDecodeError, WebSocketDisconnect):
        await _close_unauthorized(websocket)
        return
    token = msg.get("token") if isinstance(msg, dict) and msg.get("type") == "auth" else None
    info = await asyncio.to_thread(_check_token, token if isinstance(token, str) else None)
    if info is None:
        await _close_unauthorized(websocket)
        return
    user_id, family_id, readable, show = info
    conn = Connection(websocket, user_id, family_id, readable, show_online=show)
    hub.add(conn)
    await websocket.send_json({"type": "welcome", "protocol": PROTOCOL, "user_id": str(user_id)})
    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw.encode()) > MAX_MESSAGE_BYTES:
                await websocket.close(code=1009, reason="Nachricht zu groß")
                return
            if raw == "ping":
                await websocket.send_json({"type": "pong"})
                continue
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                msg = None
            reply = (
                await _handle(conn, msg)
                if isinstance(msg, dict)
                else {"type": "error", "detail": "Unbekannter Befehl"}
            )
            if reply is not None:
                await websocket.send_json(reply)
    except WebSocketDisconnect:
        return
    finally:
        hub.remove(conn)


class PresenceOut(BaseModel):
    user_id: uuid.UUID
    online: bool
    last_seen_at: datetime | None


@router.get("/presence", response_model=list[PresenceOut])
def presence(
    current: CurrentUser = Depends(require("users", "read")),  # noqa: B008
    db: Session = Depends(get_db),  # noqa: B008
) -> list[PresenceOut]:
    """Wer aus der Familie gerade online ist bzw. wann zuletzt – nur bei „Online-Status zeigen“."""
    from sqlalchemy import select

    from app.modules.users.models import User

    users = db.scalars(
        select(User).where(User.family_id == current.user.family_id, User.is_active.is_(True))
    )
    out = []
    for u in users:
        if u.id == current.id:
            continue
        visible = (u.settings or {}).get("show_online", True) is not False
        online = visible and hub.is_online(u.family_id, u.id)
        out.append(
            PresenceOut(
                user_id=u.id,
                online=online,
                last_seen_at=u.last_seen_at if visible and not online else None,
            )
        )
    return out


async def _close_unauthorized(websocket: WebSocket) -> None:
    try:
        await websocket.close(code=4401, reason="Nicht angemeldet")
    except RuntimeError:
        pass
