"""Wiederholungen und Zeitzonen (ohne Datenbank)."""

from datetime import UTC, datetime, timedelta

import pytest

from app.core.timeutil import (
    BERLIN,
    RecurrenceError,
    berlin_label,
    next_occurrence_after,
    occurrences,
    validate_rrule,
)


def b(*args) -> datetime:
    """Zeitpunkt in Berliner Ortszeit -> UTC."""
    return datetime(*args, tzinfo=BERLIN).astimezone(UTC)


def test_woechentlich_bleibt_ortszeit_ueber_zeitumstellung():
    start = b(2026, 10, 14, 10, 0)  # Mittwoch, Sommerzeit
    occ = list(
        occurrences(
            start, start + timedelta(hours=1), "FREQ=WEEKLY", [], b(2026, 10, 1), b(2026, 11, 5)
        )
    )
    local_hours = {o[0].astimezone(BERLIN).hour for o in occ}
    assert local_hours == {10}  # vor und nach dem 25.10. jeweils 10:00 Ortszeit
    assert {o[0].hour for o in occ} == {8, 9}  # in UTC verschiebt es sich
    assert len(occ) == 4


def test_ausnahmen_und_fenster():
    start = b(2026, 12, 1, 18, 0)
    rule = "FREQ=DAILY;COUNT=5"
    skip = b(2026, 12, 3, 18, 0)
    occ = list(
        occurrences(
            start, start + timedelta(hours=2), rule, [skip], b(2026, 12, 1), b(2026, 12, 31)
        )
    )
    days = [o[0].astimezone(BERLIN).day for o in occ]
    assert days == [1, 2, 4, 5]


def test_mehrtaegiger_termin_reicht_ins_fenster():
    start = b(2026, 7, 20, 0, 0)
    end = b(2026, 8, 3, 0, 0)  # Urlaub zwei Wochen
    assert list(occurrences(start, end, None, [], b(2026, 7, 27), b(2026, 7, 28)))
    assert not list(occurrences(start, end, None, [], b(2026, 8, 4), b(2026, 8, 5)))


def test_geburtstag_jaehrlich_und_until_als_datum():
    start = b(2015, 3, 9, 0, 0)
    occ = list(
        occurrences(
            start, start + timedelta(days=1), "FREQ=YEARLY", [], b(2026, 1, 1), b(2028, 1, 1)
        )
    )
    assert [o[0].astimezone(BERLIN).year for o in occ] == [2026, 2027]
    occ2 = list(
        occurrences(
            start,
            start + timedelta(days=1),
            "FREQ=YEARLY;UNTIL=20261231",
            [],
            b(2026, 1, 1),
            b(2030, 1, 1),
        )
    )
    assert len(occ2) == 1


def test_naechstes_vorkommen_fuer_wiederkehrende_aufgaben():
    due = b(2026, 12, 4, 18, 0)  # Freitag
    nxt = next_occurrence_after(due, "FREQ=WEEKLY;BYDAY=FR", due)
    assert nxt.astimezone(BERLIN) == datetime(2026, 12, 11, 18, 0, tzinfo=BERLIN)
    assert next_occurrence_after(due, "FREQ=WEEKLY;COUNT=1", due) is None


@pytest.mark.parametrize(
    "rule",
    [
        "FREQ=SECONDLY",
        "FREQ=WEEKLY;FOO=1",
        "FREQ=WEEKLY;INTERVAL=0",
        "quatsch",
        "FREQ=DAILY;COUNT=5000",
        "X" * 400,
    ],
)
def test_ungueltige_regeln_werden_abgelehnt(rule):
    with pytest.raises(RecurrenceError):
        validate_rrule(rule)


def test_gueltige_regel_wird_normalisiert():
    assert validate_rrule("rrule:freq=weekly;byday=mo,we") == "FREQ=WEEKLY;BYDAY=MO,WE"
    assert validate_rrule("") is None
    assert validate_rrule(None) is None


def test_deutsche_beschriftung():
    assert berlin_label(b(2026, 12, 2, 10, 0)) == "Mi., 02.12. um 10:00 Uhr"
    assert berlin_label(b(2026, 12, 2, 0, 0), all_day=True) == "Mi., 02.12."
