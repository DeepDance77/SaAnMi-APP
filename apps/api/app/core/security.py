"""Passwort-Hashing mit Argon2id.

Wird ab Phase 2 (Benutzerverwaltung) für Login und Benutzeranlage genutzt.
Parameter: Empfehlung RFC 9106 / OWASP ("second recommended option"):
m = 64 MiB, t = 3, p = 4. Passt auf eine Always-Free-ARM-VM.
"""

from argon2 import PasswordHasher, Type
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=64 * 1024,  # KiB
    parallelism=4,
    hash_len=32,
    salt_len=16,
    type=Type.ID,
)


def hash_password(password: str) -> str:
    """Gibt einen Argon2id-Hash im PHC-Format zurück (enthält Salt und Parameter)."""
    if not password:
        raise ValueError("Leeres Passwort ist nicht erlaubt")
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    """Prüft ein Passwort. Liefert False statt einer Ausnahme bei Nichtübereinstimmung."""
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(password_hash: str) -> bool:
    """True, wenn der Hash mit älteren Parametern erzeugt wurde und erneuert werden sollte."""
    return _hasher.check_needs_rehash(password_hash)
