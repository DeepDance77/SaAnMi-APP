"""WebSocket für Echtzeitfunktionen (Einkaufslisten, Nachrichten; später Standorte).

Ablauf (Protokoll 2):
1. Client verbindet sich mit /api/v1/ws
2. Erste Nachricht innerhalb von 5 Sekunden: {"type": "auth", "token": "<Access-Token>"}
   (Token bewusst nicht in der URL, damit es nicht in Server-Logs landet)
3. Server antwortet {"type": "welcome", "protocol": 2, "user_id": "..."}
4. Danach: "ping" -> {"type": "pong"}; der Server schickt Ereignisse wie
   {"type": "shopping", "list_id": "...", "action": "item_added"}
   {"type": "message", "conversation_id": "...", "message_id": "..."}

Ein Client erhält nur Ereignisse, die er auch über die REST-API lesen dürfte:
Einkaufsereignisse nur mit shopping:read, Nachrichten nur als Mitglied der Unterhaltung.
Ereignisse enthalten bewusst keine Inhalte – der Client lädt nach (mit Rechteprüfung).
"""

import asyncio
import json
import logging
import threading
import uuid
from collections.abc import Iterable
from dataclasses import dataclass, field

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.db.session import _session_factory
from app.modules.auth.deps import authenticate_token

router = APIRouter(tags=["realtime"])
log = logging.getLogger("saanmi.realtime")

PROTOCOL = 2
MAX_MESSAGE_BYTES = 4096
AUTH_TIMEOUT_SECONDS = 5


@dataclass(eq=False)
class Connection:
    websocket: WebSocket
    user_id: uuid.UUID
    family_id: uuid.UUID
    readable_areas: set[str] = field(default_factory=set)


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
        self._loop = asyncio.get_running_loop()
        with self._lock:
            self._by_family.setdefault(conn.family_id, set()).add(conn)

    def remove(self, conn: Connection) -> None:
        with self._lock:
            conns = self._by_family.get(conn.family_id)
            if conns is not None:
                conns.discard(conn)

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
    ) -> None:
        """Ereignis an passende Verbindungen senden (aus jedem Thread aufrufbar)."""
        loop = self._loop
        if loop is None or loop.is_closed():
            return
        allowed_users = set(user_ids) if user_ids is not None else None
        with self._lock:
            targets = [
                c
                for c in self._by_family.get(family_id, set())
                if (area is None or area in c.readable_areas)
                and (allowed_users is None or c.user_id in allowed_users)
            ]
        if not targets:
            return
        payload = json.dumps(message, default=str)

        async def _send() -> None:
            for c in targets:
                try:
                    await c.websocket.send_text(payload)
                except Exception:  # noqa: BLE001 – Verbindung bereits geschlossen
                    self.remove(c)

        try:
            asyncio.run_coroutine_threadsafe(_send(), loop)
        except RuntimeError:
            pass


hub = Hub()


def _check_token(token: str | None):
    db = _session_factory()()
    try:
        current = authenticate_token(db, token)
        if current is None:
            return None
        readable = {area for area, actions in current.permissions.items() if "read" in actions}
        return current.id, current.user.family_id, readable
    finally:
        db.close()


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
    user_id, family_id, readable = info
    conn = Connection(websocket, user_id, family_id, readable)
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
            else:
                await websocket.send_json({"type": "error", "detail": "Unbekannter Befehl"})
    except WebSocketDisconnect:
        return
    finally:
        hub.remove(conn)


async def _close_unauthorized(websocket: WebSocket) -> None:
    try:
        await websocket.close(code=4401, reason="Nicht angemeldet")
    except RuntimeError:
        pass
