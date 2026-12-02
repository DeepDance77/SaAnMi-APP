import pytest

from app.core.security import hash_password, needs_rehash, verify_password


def test_hash_ist_argon2id_und_nicht_klartext():
    h = hash_password("Geheim!123")
    assert h.startswith("$argon2id$")
    assert "Geheim!123" not in h
    assert "m=65536,t=3,p=4" in h


def test_gleiche_passwoerter_ergeben_unterschiedliche_hashes():
    assert hash_password("abc12345") != hash_password("abc12345")


def test_verifikation_korrekt_und_falsch():
    h = hash_password("Richtig-1")
    assert verify_password("Richtig-1", h) is True
    assert verify_password("Falsch-1", h) is False


def test_ungueltiger_hash_liefert_false():
    assert verify_password("egal", "kein-gueltiger-hash") is False


def test_leeres_passwort_wird_abgelehnt():
    with pytest.raises(ValueError):
        hash_password("")


def test_aktueller_hash_braucht_kein_rehash():
    assert needs_rehash(hash_password("abc12345")) is False
