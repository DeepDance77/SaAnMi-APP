"""Fachmodule der SaAnMi APP (je ein Unterpaket mit models, schemas, service, router).

Geplante Pakete (werden in der jeweiligen Phase angelegt):
  users         – Phase 2: Konten, Rollen, Berechtigungen, Sitzungen
  dashboard     – Phase 3
  calendar      – Phase 4
  tasks         – Phase 4
  notifications – Phase 4: gemeinsames Benachrichtigungs- und Push-System
  shopping      – Phase 5
  messages      – Phase 5
  locator       – Phase 6: Family Locator (Standorte, Favoritenorte, Geofencing)
  trips, documents, gallery – Phase 7
  wishlists, meals, board   – Phase 8
  budget        – Phase 9

Jedes Modul prüft Berechtigungen im Backend über eine zentrale
Berechtigungs-Dependency (Bereich + Aktion), siehe docs/ARCHITECTURE.md.
"""
