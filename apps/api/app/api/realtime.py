"""WebSocket-Grundgerüst für Echtzeitfunktionen.

Phase 1: nur Verbindungsaufbau und Ping/Pong zum Testen der Infrastruktur
(Caddy leitet WebSockets durch). Es werden KEINE Familiendaten übertragen.

Ab Phase 2 wird beim Verbindungsaufbau ein gültiges Token verlangt; ab
Phase 5/6 laufen hier Einkaufslisten-, Chat- und Standort-Ereignisse
über den ConnectionManager (Kanäle pro Familie/Benutzer).
"""

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter(tags=["realtime"])

MAX_MESSAGE_BYTES = 4096


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    await websocket.send_json({"type": "welcome", "protocol": 1})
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
