"""Zeit und Wiederholungen.

Gespeichert wird immer UTC. Wiederholungen werden in der Familienzeitzone
(Europe/Berlin) berechnet: Ein wöchentlicher Termin um 10:00 bleibt auch nach der
Zeitumstellung um 10:00 Ortszeit.
"""

import re
from collections.abc import Iterable, Iterator
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from dateutil.rrule import rrulestr

BERLIN = ZoneInfo("Europe/Berlin")

ALLOWED_FREQ = {"DAILY", "WEEKLY", "MONTHLY", "YEARLY"}
_ALLOWED_KEYS = {"FREQ", "INTERVAL", "COUNT", "UNTIL", "BYDAY", "BYMONTHDAY", "BYMONTH"}
_RULE_RE = re.compile(r"^[A-Z]+=[A-Z0-9,+\-]+(;[A-Z]+=[A-Z0-9,+\-]+)*$")
MAX_OCCURRENCES = 2000  # Schutz vor endlosen Berechnungen


class RecurrenceError(ValueError):
    pass


def utcnow() -> datetime:
    return datetime.now(UTC)


def validate_rrule(rule: str | None) -> str | None:
    """Prüft eine Wiederholungsregel (Teilmenge von RFC 5545). Liefert sie normalisiert."""
    if rule is None:
        return None
    rule = rule.strip().upper().removeprefix("RRULE:")
    if not rule:
        return None
    if len(rule) > 300 or not _RULE_RE.fullmatch(rule):
        raise RecurrenceError("Ungültige Wiederholungsregel")
    parts = dict(p.split("=", 1) for p in rule.split(";"))
    if set(parts) - _ALLOWED_KEYS:
        raise RecurrenceError("Nicht unterstützte Angabe in der Wiederholungsregel")
    if parts.get("FREQ") not in ALLOWED_FREQ:
        raise RecurrenceError(
            "Wiederholung muss täglich, wöchentlich, monatlich oder jährlich sein"
        )
    interval = int(parts.get("INTERVAL", "1"))
    if not 1 <= interval <= 366:
        raise RecurrenceError("Ungültiges Intervall")
    if "COUNT" in parts and not 1 <= int(parts["COUNT"]) <= 1000:
        raise RecurrenceError("Anzahl der Wiederholungen muss zwischen 1 und 1000 liegen")
    try:
        rrulestr(rule, dtstart=datetime(2026, 1, 1, tzinfo=BERLIN))
    except (ValueError, TypeError) as e:
        raise RecurrenceError("Ungültige Wiederholungsregel") from e
    return rule


def _rule(rule: str, dtstart_utc: datetime):
    local_start = dtstart_utc.astimezone(BERLIN)
    # UNTIL muss bei zeitzonenbehaftetem Start in UTC angegeben sein
    parts = rule.split(";")
    fixed = []
    for p in parts:
        if p.startswith("UNTIL=") and not p.endswith("Z"):
            value = p[6:]
            if len(value) == 8:  # nur Datum -> Ende des Tages in Berlin
                d = datetime.strptime(value, "%Y%m%d").replace(
                    hour=23, minute=59, second=59, tzinfo=BERLIN
                )
            else:
                d = datetime.strptime(value, "%Y%m%dT%H%M%S").replace(tzinfo=BERLIN)
            p = "UNTIL=" + d.astimezone(UTC).strftime("%Y%m%dT%H%M%SZ")
        fixed.append(p)
    return rrulestr(";".join(fixed), dtstart=local_start)


def occurrences(
    start_at: datetime,
    end_at: datetime,
    rule: str | None,
    exdates: Iterable[datetime],
    window_start: datetime,
    window_end: datetime,
) -> Iterator[tuple[datetime, datetime]]:
    """Alle Vorkommen (Beginn, Ende) in UTC, die das Fenster [window_start, window_end) berühren."""
    duration = end_at - start_at
    excluded = {d.astimezone(UTC).replace(microsecond=0) for d in exdates}
    if not rule:
        if start_at < window_end and start_at + duration >= window_start:
            yield start_at, end_at
        return
    # Termine, die vor dem Fenster beginnen, aber hineinreichen, berücksichtigen
    search_from = (window_start - duration).astimezone(BERLIN)
    r = _rule(rule, start_at)
    count = 0
    for local in r.xafter(search_from, inc=True):
        occ_start = local.astimezone(UTC)
        if occ_start >= window_end:
            break
        count += 1
        if count > MAX_OCCURRENCES:
            break
        if occ_start.replace(microsecond=0) in excluded:
            continue
        if occ_start + duration >= window_start:
            yield occ_start, occ_start + duration


def next_occurrence_after(start_at: datetime, rule: str, after: datetime) -> datetime | None:
    """Nächstes Vorkommen strikt nach `after` (UTC) oder None, wenn die Regel endet."""
    nxt = _rule(rule, start_at).after(after.astimezone(BERLIN), inc=False)
    return nxt.astimezone(UTC) if nxt else None


def berlin_label(dt: datetime, all_day: bool = False) -> str:
    """z. B. 'Mi., 02.12. um 10:00 Uhr' oder 'Mi., 02.12.' (ganztägig)."""
    local = dt.astimezone(BERLIN)
    days = ["Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa.", "So."]
    base = f"{days[local.weekday()]}, {local:%d.%m.}"
    return base if all_day else f"{base} um {local:%H:%M} Uhr"


def clamp_window(start: datetime, end: datetime, max_days: int = 400) -> tuple[datetime, datetime]:
    if end <= start:
        raise ValueError("Das Ende des Zeitraums muss nach dem Beginn liegen")
    if end - start > timedelta(days=max_days):
        raise ValueError(f"Der Zeitraum darf höchstens {max_days} Tage umfassen")
    return start, end
