"""Einfaches Rate Limiting im Arbeitsspeicher (gleitendes Zeitfenster).

Ausreichend, weil das Backend mit genau einem Prozess läuft (siehe
docs/ARCHITECTURE.md). Bei mehreren Prozessen müsste der Zähler in die
Datenbank wandern. Die dauerhafte Kontosperre nach Fehlversuchen liegt
ohnehin in der Datenbank (users.locked_until).
"""

import ipaddress
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status


class RateLimiter:
    def __init__(self, limit: int, window_seconds: float) -> None:
        self.limit = limit
        self.window = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def hit(self, key: str) -> bool:
        """Zählt einen Versuch. False, wenn das Limit überschritten ist."""
        now = time.monotonic()
        with self._lock:
            q = self._hits[key]
            while q and now - q[0] > self.window:
                q.popleft()
            if len(q) >= self.limit:
                return False
            q.append(now)
            if len(self._hits) > 10_000:  # Speicher begrenzen
                for k in [k for k, v in self._hits.items() if not v]:
                    del self._hits[k]
            return True

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unbekannt"


def valid_ip(request: Request | None) -> str | None:
    """IP-Adresse für die Datenbank (Typ inet) – None, wenn keine gültige Adresse vorliegt."""
    if request is None or request.client is None:
        return None
    try:
        return str(ipaddress.ip_address(request.client.host))
    except ValueError:
        return None


def enforce(limiter: RateLimiter, key: str) -> None:
    if not limiter.hit(key):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Zu viele Versuche. Bitte warte einige Minuten.",
            headers={"Retry-After": str(int(limiter.window))},
        )


# Grenzwerte pro IP-Adresse
login_limiter = RateLimiter(limit=10, window_seconds=300)
refresh_limiter = RateLimiter(limit=60, window_seconds=300)
sensitive_limiter = RateLimiter(limit=10, window_seconds=300)  # Passwortänderung u. Ä.
shortcut_limiter = RateLimiter(limit=30, window_seconds=300)  # iPhone-Kurzbefehl-Links
apk_download_limiter = RateLimiter(limit=20, window_seconds=300)  # Android-App-Downloads
