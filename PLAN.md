# Umsetzungsplan: Multi-Bundesland Open-Fischerprüfung

Dieses Dokument beschreibt den Gesamtplan zur Erweiterung von **Open Fischerprüfung** auf alle **16 deutschen Bundesländer** und dient zugleich als persistentes Fortschrittsprotokoll (Checkpointing), damit nach jedem abgeschlossenen Teilschritt der Stand auf der Festplatte dokumentiert ist.

---

## 1. Architektur & Design-Entscheidungen

### 1.1 Einheitliche Dateistruktur & Lazy Loading
Alle Daten liegen unter `web/data/` und werden vom Frontend bedarfsorientiert (**Lazy Loading**) geladen:
- `web/data/index.json`: Zentrales Manifest aller 16 Bundesländer (~12 KB, wird einmalig beim App-Start geladen).
- `web/data/{bundesland}/fragen.json`: Fragenkatalog + Metadaten + `pruefungsregeln` für jedes der 16 Bundesländer (wird erst geladen, wenn *Üben*, *Probeklausur* oder ein `#Nr.`-Chip in *Lernen* geöffnet wird).
- `web/data/{bundesland}/lernen.json`: Thematisches Kompaktwissen für alle 8 verfügbaren Bundesländer mit 100 % Fragenabdeckung (sowie strukturierte Platzhalterdateien für die 8 nicht verfügbaren Bundesländer; wird erst geladen, wenn die *Lernen*-Ansicht aktiv ist).

### 1.2 Umgang mit fehlenden offiziellen Lösungen (KI-Analyse & Kennzeichnung)
In **4 verfügbaren Bundesländern** (`mecklenburg-vorpommern`, `nordrhein-westfalen`, `saarland`, `schleswig-holstein`) veröffentlichen die Behörden offiziell nur die Fragen ohne Lösungsschlüssel:
- Top-Level bleibt `"loesungen_enthalten": false`, ergänzt um `"ki_loesungen": true` und `"ki_hinweis"`.
- Jede Textfrage wird fachlich analysiert (inkl. Abgleich identischer Fragen aus dem bundeseinheitlichen Fragenkatalog) und erhält `"richtige_antwort"`, `"richtige_antwort_text"`, `"erklaerung"` sowie **`"ki_generiert": true`**.
- Reine Bildfragen ohne Abbildung im Textkatalog (z. B. *„Welche Fischart ist abgebildet?“*) erhalten `"richtige_antwort": null`, `"ki_generiert": false`, `"bildfrage_ohne_abbildung": true` und werden aus Zufallstraining & Probeklausur automatisch ausgeschlossen.
- Im UI erscheint bei diesen Bundesländern ein deutliches Hinweisbanner sowie an jeder KI-beantworteten Frage das Badge **`🤖 KI-generierte Lösung`**.

### 1.3 Offizielle Prüfungsregeln je Bundesland (`pruefungsregeln`)

| Bundesland | Fragen | Aufteilung | Zeit | Bestehen gesamt | Bestehen je Sachgebiet | Rechtsgrundlage |
| :--- | ---: | :--- | ---: | :--- | :--- | :--- |
| **Bayern** | 60 | 5 × 12 (SG 1–5) | 60 Min. | ≥ 45 / 60 | ≥ 6 / 12 | AVBayFiG |
| **Brandenburg** | 60 | 5 × 12 (SG I–V) | 120 Min. | ≥ 45 / 60 | ≥ 6 / 12 | AngPrO Brandenburg |
| **Hessen** | 60 | 5 × 12 | 120 Min. | ≥ 45 / 60 | ≥ 9 / 12 | HFischV |
| **Mecklenburg-Vorpommern** | 60 | 5 × 12 | 90 Min. | ≥ 45 / 60 | ≥ 6 / 12 | FSchPrVO M-V |
| **Nordrhein-Westfalen** | 60 | 6 × 10 (A–F) | 60 Min. | ≥ 45 / 60 | ≥ 6 / 10 | FischPrO NRW |
| **Saarland** | 60 | 5 × 12 | 120 Min. | ≥ 45 / 60 | Keine Fachgrenze (`0`) | SFischPrVO |
| **Sachsen** | 60 | 5 × 12 | 90 Min. | ≥ 45 / 60 | ≥ 8 / 12 | SächsFischVO |
| **Schleswig-Holstein** | 50 *(offiziell 60)* | 5 × 10 Text-SG *(offiziell 6 × 10 inkl. SFk-Bilder)* | 90 Min. | ≥ 38 / 50 *(offiziell 45 / 60)* | ≥ 6 / 10 | LFischG-DVO SH |

### 1.4 Multi-Bundesland-Routing
- Kanonisches Format für verfügbare Länder: `#/{bundesland}/{lernen|ueben|probeklausur}[/{sub1}[/{sub2}]]` (z. B. `#/bayern/ueben`, `#/hessen/lernen/afk`).
- Nicht verfügbare Länder: `#/{bundesland}` (z. B. `#/baden-wuerttemberg`, `#/hamburg`) → zeigt Status, Begründung, Prüfungsdetails und offizielle Links.
- **Abwärtskompatibilität:** Alte Links ohne Bundesland (`#/lernen`, `#/ueben`, `#/probeklausur`) lösen automatisch auf `hessen` auf (`#/hessen/...`).

### 1.5 Abwärtskompatibles Multi-Bundesland-`localStorage`
- Aktives Bundesland: `open_fischerpruefung_state_v1` (Standard: `"hessen"`).
- Theme & View: `open_fischerpruefung_theme` / `open_fischerpruefung_view_v1` (Fallback auf `fischerpruefung_hessen_theme` / `fischerpruefung_hessen_view_v1`).
- Fortschritt pro Land: `open_fischerpruefung_progress_v1_{slug}` (migriert für `hessen` automatisch aus `fischerpruefung_hessen_progress_v1` bzw. `fk_hessen_progress_v1`).
- Gelernte Themen pro Land: `open_fischerpruefung_learn_done_v1_{slug}` (migriert für `hessen` automatisch aus `fischerpruefung_hessen_learn_done_v1`).
- QR-/Link-Sync (`#sync=...`): speichert `b: bundesland` im Token; alte Tokens ohne `b` werden als `"hessen"` importiert.

---

## 2. Checkliste & Fortschritt (wird fortlaufend aktualisiert)

- [x] **Task 1:** `PLAN.md` mit Architektur, Prüfungsregeln und Checkliste erstellen
- [x] **Task 2:** Offizielle `pruefungsregeln` in allen 16 `web/data/{slug}/fragen.json`, `web/data/index.json` & `scripts/build_bundeslaender_json.py` hinterlegen
- [x] **Task 3:** Website-Frontend (`web/index.html`, `web/styles.css`, `web/app.js`) auf 16 Bundesländer, Nicht-verfügbar-Ansicht, KI-Badges, dynamische Probeklausur-Regeln, Multi-State-Routing und abwärtskompatibles `localStorage` umstellen
- [x] **Task 4:** KI-Antworten & Erklärungen (`ki_generiert: true`) für **Schleswig-Holstein** (`548` Fragen) erzeugen & validieren
- [x] **Task 5:** KI-Antworten & Erklärungen (`ki_generiert: true`) für **Nordrhein-Westfalen** (`359` Fragen) erzeugen & validieren
- [x] **Task 6:** KI-Antworten & Erklärungen (`ki_generiert: true`) für **Saarland** (`541` Fragen) erzeugen & validieren
- [x] **Task 7:** KI-Antworten & Erklärungen (`ki_generiert: true`) für **Mecklenburg-Vorpommern** (`1.072` Fragen) erzeugen & validieren
- [x] **Task 8:** Strukturierte Platzhalter-`lernen.json` für die **8 nicht verfügbaren Bundesländer** anlegen
- [x] **Task 9:** `web/data/brandenburg/lernen.json` (`597` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 10:** `web/data/bayern/lernen.json` (`1.052` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 11:** `web/data/sachsen/lernen.json` (`1.027` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 12:** `web/data/nordrhein-westfalen/lernen.json` (`359` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 13:** `web/data/schleswig-holstein/lernen.json` (`548` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 14:** `web/data/saarland/lernen.json` (`541` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 15:** `web/data/mecklenburg-vorpommern/lernen.json` (`1.072` Fragen, 100 % Abdeckung) erzeugen & validieren
- [x] **Task 16:** Gesamtvalidierung aller 33 JSON-Dateien & Live-Browsertest über mehrere Bundesländer
