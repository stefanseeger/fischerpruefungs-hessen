# open-fischerpruefung

Offene, interaktive Lern- und Prüfungsvorbereitung für die staatliche Fischerprüfung (aktuell: Hessen, Stand 2025).

**Live-Website (GitHub Pages):**
👉 https://stefanseeger.github.io/open-fischerpruefung/

**Repository:**
👉 https://github.com/stefanseeger/open-fischerpruefung

## Funktionen

- **1. Lernen (Kompaktwissen):**
  - Alle 563 Prüfungsfragen und Lösungen aus allen 5 Sachgebieten thematisch gegliedert, kurz und bündig zusammengefasst
  - Volltext- und Fragennummern-Suche (`#Nr.`), direkter Klick auf jede `#Nr.`-Marke zum Üben der Originalfrage sowie automatische *Gelernt*-Markierung bei 100 % richtigen Thema-Fragen
- **2. Üben (Zufallstraining & Fragenkatalog):**
  - Sachgebiets- und Pool-Auswahl (*Nur offene Fragen*, *Nur falsch beantwortete*, *Alle Fragen*) ohne Zeitlimit mit sofortiger Auswertung und Erklärungen
  - Durchsuchbarer Fragenkatalog mit Suche nach Stichworten, Antworten oder Katalognummern sowie Filter nach Sachgebiet und Antwortstatus
- **3. Probeklausur nach Prüfungsordnung (HFischV):**
  - 60 zufällig ausgewählte Fragen (12 Fragen je Sachgebiet aus allen 5 Sachgebieten)
  - 120 Minuten Countdown-Timer mit automatischer Abgabe
  - Offizielle Auswertung erst nach Abgabe: mindestens 45/60 gesamt und mindestens 9/12 in jedem einzelnen Sachgebiet
  - Gespeicherter Klausurverlauf inklusive Detailauswertung mit Erklärtexten
- **Synchronisierung & Navigation:**
  - Bidirektionale Synchronisierung aller beantworteten Fragen (inkl. Probeklausuren und gelernter Themen) über alle Bereiche, Browser-Tabs sowie geräteübergreifend per QR-Code/Sync-Link
  - Hash-Routing (`#/lernen`, `#/ueben`, `#/probeklausur`) mit Unterstützung der Browser-History
  - Hell-/Dunkelmodus und responsives Design für Desktop und Mobilgeräte
- **Offline & PWA:**
  - Als App installierbar; die App-Oberfläche wird für die Offline-Nutzung zwischengespeichert
  - Fragen und Lerninhalte des aktuell gewählten Bundeslands werden automatisch gespeichert
  - Offline sind im Bundesland-Auswahlmenü nur zwischengespeicherte Kataloge auswählbar

## Quelle des Fragenkatalogs

- Übersicht Fischerei (Landesportal Hessen): https://landwirtschaft.hessen.de/wasser/fischerei
- Verwendeter Fragenkatalog (2025): [fischerpruefungsfragen_und-antworten_hessen_mit_loesungen.pdf](https://landwirtschaft.hessen.de/sites/landwirtschaft.hessen.de/files/2025-06/fischerpruefungsfragen_und-antworten_hessen_mit_loesungen.pdf)

## Lokal starten

```bash
python server.py
```

Danach im Browser `http://127.0.0.1:8765` öffnen.

Die Offline-Funktionen und Installation als PWA sind in unterstützten Browsern verfügbar, wenn die Website über HTTPS oder lokal über `localhost` geöffnet wird.
