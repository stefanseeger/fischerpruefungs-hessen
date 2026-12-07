#!/usr/bin/env python3
"""
Erzeugt für alle 16 deutschen Bundesländer strukturierte JSON-Dateien im Ordner
`pruefungsfragen/` (plus `pruefungsfragen/index.json`) aus amtlichen bzw.
offiziellen Verbandsquellen.

WICHTIG: Mit `py -3.10` ausführen (benötigt `pymupdf`).
"""

from __future__ import annotations

import datetime
import http.cookiejar
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

import pymupdf

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "web" / "data"
CACHE_DIR = Path(
    os.environ.get("OPEN_FP_PDF_CACHE")
    or (Path(tempfile.gettempdir()) / "open-fischerpruefung-pdfs")
)
CACHE_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
SCHEMA_VERSION = "1.0"
_TODAY = datetime.date.today()
FETCHED_AT = _TODAY.isoformat()
NEXT_CHECK = (_TODAY + datetime.timedelta(days=180)).isoformat()

AMTLICHES_WERK_HINWEIS = (
    "Amtliches Werk gemäß § 5 UrhG (unveränderte Textwiedergabe mit Quellenangabe "
    "gem. §§ 62, 63 UrhG). Urheberrechtlich geschützte Abbildungen/Grafiken aus "
    "Original-PDFs sind nicht enthalten."
)
NRW_WERK_HINWEIS = (
    "Amtliches Werk (Anlage zur Rechtsverordnung) gemäß § 5 Abs. 1 UrhG "
    "(unveränderte Textwiedergabe mit Quellenangabe gem. §§ 62, 63 UrhG)."
)
SH_WERK_HINWEIS = (
    "Amtliches Werk gemäß § 5 UrhG; laut MLLEV Schleswig-Holstein unterliegen die "
    "Fragen keinen lizenzrechtlichen Beschränkungen und dürfen frei verwendet werden. "
    "Urheberrechtlich geschützte Abbildungen sind nicht enthalten."
)
UNAVAILABLE_LIZENZ_HINWEIS = (
    "Keine Frageninhalte übernommen (nicht öffentlich frei zugänglich bzw. "
    "ausdrücklicher Urheberrechtsvorbehalt)."
)

PRUEFUNGSORDNUNG: dict[str, dict] = {
    "bayern": {
        "rechtsgrundlage": "AVBayFiG (Bayern)",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 60,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 6,
        "praxispruefung": None,
        "sachgebiete": [
            {
                "titel": "1. Fischkunde",
                "anzahl": 12,
                "kategorien": [
                    "1. Fischkunde",
                    "B2. Bildfragen – Fischkunde / Fischarten",
                ],
            },
            {
                "titel": "2. Gewässerkunde",
                "anzahl": 12,
                "kategorien": [
                    "2. Gewässerkunde",
                    "B1. Bildfragen – Gewässerkunde / Insektenlarven",
                ],
            },
            {
                "titel": "3. Schutz und Pflege der Fischgewässer, Fischhege",
                "anzahl": 12,
                "kategorien": [
                    "3. Schutz und Pflege der Fischgewässer, Fischhege",
                ],
            },
            {
                "titel": "4. Fanggeräte, fischereiliche Praxis, Behandlung gefangener Fische",
                "anzahl": 12,
                "kategorien": [
                    "4. Fanggeräte, fischereiliche Praxis, Behandlung gefangener Fische",
                    "B3. Bildfragen – Fanggeräte",
                    "B4. Bildfragen – Angelknoten",
                ],
            },
            {
                "titel": "5. Einschlägige Rechtsvorschriften",
                "anzahl": 12,
                "kategorien": [
                    "5. Einschlägige Rechtsvorschriften",
                ],
            },
        ],
    },
    "brandenburg": {
        "rechtsgrundlage": "FischScheinV (Brandenburg)",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 120,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 6,
        "praxispruefung": None,
        "sachgebiete": [
            {"titel": c, "anzahl": 12, "kategorien": [c]}
            for c in [
                "I. Fischkunde und -hege",
                "II. Pflege der Fischgewässer",
                "III. Fanggeräte und deren Gebrauch",
                "IV. Behandlung der gefangenen Fische",
                "V. Einschlägige Rechtsvorschriften",
            ]
        ],
    },
    "hessen": {
        "rechtsgrundlage": "HFischV (Hessen)",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 120,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 9,
        "praxispruefung": None,
        "sachgebiete": [
            {"titel": c, "anzahl": 12, "kategorien": [c]}
            for c in [
                "1. Allgemeine Fischkunde (AFk)",
                "2. Gewässerökologie (GeÖ)",
                "3. Rechtskunde (Rk)",
                "4. Gerätekunde (Gk)",
                "5. Spezielle Fischkunde",
            ]
        ],
    },
    "mecklenburg-vorpommern": {
        "rechtsgrundlage": "FSchPrVO M-V",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 90,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 6,
        "praxispruefung": None,
        "sachgebiete": [
            {"titel": c, "anzahl": 12, "kategorien": [c]}
            for c in [
                "Allgemeine Fischkunde",
                "Besondere Fischkunde",
                "Gewässerkunde",
                "Gerätekunde",
                "Rechtskunde",
            ]
        ],
    },
    "nordrhein-westfalen": {
        "rechtsgrundlage": "Fischerprüfungsordnung NRW (FischPrO)",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 60,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 6,
        "praxispruefung": (
            "Zusätzlicher Praxisteil vor Ort: Fischbestimmung (6 Bildtafeln, mind. 4 richtig) "
            "sowie Zusammenstellen einer Angelrute."
        ),
        "sachgebiete": [
            {"titel": c, "anzahl": 10, "kategorien": [c]}
            for c in [
                "A. ALLGEMEINE FISCHKUNDE",
                "B. SPEZIELLE FISCHKUNDE",
                "C. GEWÄSSERKUNDE UND FISCHHEGE",
                "D. NATUR- UND TIERSCHUTZ",
                "E. GERÄTEKUNDE",
                "F. GESETZESKUNDE",
            ]
        ],
    },
    "saarland": {
        "rechtsgrundlage": "Landesfischereiordnung Saarland (LFO)",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 120,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 0,
        "praxispruefung": None,
        "sachgebiete": [
            {"titel": c, "anzahl": 12, "kategorien": [c]}
            for c in [
                "1. Allgemeine Fischkunde",
                "2. Besondere Fischkunde",
                "3. Gerätekunde",
                "4. Gesetzeskunde",
                "5. Gewässerkunde",
            ]
        ],
    },
    "sachsen": {
        "rechtsgrundlage": "SächsFischVO",
        "anzahl_fragen": 60,
        "zeitlimit_minuten": 90,
        "mindestpunktzahl_gesamt": 45,
        "mindestpunktzahl_pro_sachgebiet": 8,
        "praxispruefung": None,
        "sachgebiete": [
            {"titel": c, "anzahl": 12, "kategorien": [c]}
            for c in [
                "1. Allgemeine Fischkunde",
                "2. Spezielle Fischkunde",
                "3. Gewässerkunde",
                "4. Gerätekunde",
                "5. Gesetzeskunde",
            ]
        ],
    },
    "schleswig-holstein": {
        "rechtsgrundlage": "LFischG / AV-FischG SH",
        "anzahl_fragen": 50,
        "anzahl_fragen_offiziell": 60,
        "zeitlimit_minuten": 90,
        "mindestpunktzahl_gesamt": 38,
        "mindestpunktzahl_gesamt_offiziell": 45,
        "mindestpunktzahl_pro_sachgebiet": 6,
        "praxispruefung": (
            "Offiziell 60 Fragen in 6 Sachgebieten à 10 Fragen (mind. 45/60 gesamt, je 6/10) "
            "sowie vorab ein mindestens 8-stündiger Praxistag. Da ‚Spezielle Fischkunde (SFk)‘ "
            "ausschließlich 65 Bildfragen ohne frei verfügbare Abbildungen umfasst, simuliert die "
            "Online-Probeklausur die 5 textbasierten Sachgebiete (50 Fragen, anteilig mind. 38/50)."
        ),
        "sachgebiete": [
            {"titel": c, "anzahl": 10, "kategorien": [c]}
            for c in [
                "Allgemeine Fischkunde (AFk)",
                "Gewässerökologie (GeÖ)",
                "Rechtskunde (Rk)",
                "Gerätekunde (Gk)",
                "Landesspezifische Fragen (LsF) Schleswig-Holstein; Stand Januar 2026",
            ]
        ],
    },
}


def pdf_iso_date(doc: pymupdf.Document) -> str | None:
    """Extract modDate or creationDate from PDF metadata as YYYY-MM-DD."""
    meta = doc.metadata or {}
    for key in ("modDate", "creationDate"):
        val = (meta.get(key) or "").strip()
        m = re.match(r"^(?:D:)?(\d{4})(\d{2})(\d{2})", val)
        if m:
            return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    return None


def clean_ws(text: str) -> str:
    text = text.replace("\u00a0", " ").replace("\uf06f", "")
    # Fix soft hyphens or line-break hyphenation where appropriate? Keep simple whitespace normalization
    return re.sub(r"\s+", " ", text).strip()


def join_lines(parts: list[str]) -> str:
    """Join multi-line PDF fragments cleanly, repairing end-of-line hyphenation when lowercase continues."""
    out = ""
    for raw in parts:
        p = clean_ws(raw)
        if not p:
            continue
        if not out:
            out = p
        elif out.endswith("-") and len(out) >= 2 and out[-2].isalpha() and p[0].islower():
            # e.g. 'Schlaufenverbindungskno' + 'ten' or 'Sauerstoff-' + 'mangel'
            out = out + p
        else:
            out = out + " " + p
    return out.strip()


def fetch_cached(url: str, cache_name: str, force: bool = False) -> bytes:
    target = CACHE_DIR / cache_name
    if target.exists() and not force:
        return target.read_bytes()
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    data = urllib.request.urlopen(req, timeout=60).read()
    target.write_bytes(data)
    return data


def fetch_bayern_pdf(force: bool = False) -> bytes:
    target = CACHE_DIR / "bayern_2026.pdf"
    if target.exists() and not force:
        return target.read_bytes()

    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    opener.addheaders = [("User-Agent", USER_AGENT)]
    base = "https://fischerpruefung-online.bayern.de"
    downloads_url = base + "/fprApp/verwaltung/Downloads"

    html = opener.open(downloads_url, timeout=30).read().decode("utf-8", errors="replace")
    form_match = re.search(r'<form[^>]*id="downloadListForm".*?</form>', html, re.S)
    if not form_match:
        raise RuntimeError("Bayern: downloadListForm nicht gefunden")
    form = form_match.group(0)

    action = re.search(r'action="([^"]+)"', form).group(1)
    csrf = re.search(r'name="_csrf"[^>]*value="([^"]+)"', form).group(1)
    vs = re.search(r'name="javax\.faces\.ViewState"[^>]*value="([^"]+)"', form).group(1)
    docs = re.findall(
        r'name="(downloadListForm:dokumentTableAllRoles:\d+:viewDokumentAllRoles)"[^>]*value="([^"]+)"',
        form,
    )
    matches = [d for d in docs if "Prüfungsfragen" in d[1] and "2026" in d[1]]
    if not matches:
        matches = [d for d in docs if "Prüfungsfragen" in d[1]]
    if not matches:
        raise RuntimeError("Bayern: Prüfungsfragen-Dokument nicht in Download-Liste gefunden")
    btn_name, btn_val = matches[0]

    payload = urllib.parse.urlencode(
        {
            "_csrf": csrf,
            "downloadListForm_SUBMIT": "1",
            "javax.faces.ViewState": vs,
            btn_name: btn_val,
        }
    ).encode("utf-8")
    req = urllib.request.Request(base + action, data=payload, headers={"Referer": downloads_url})
    pdf_bytes = opener.open(req, timeout=60).read()
    if pdf_bytes[:4] != b"%PDF":
        raise RuntimeError(f"Bayern: Erwartete PDF-Antwort, erhielt {pdf_bytes[:100]!r}")
    target.write_bytes(pdf_bytes)
    return pdf_bytes


# ---------------------------------------------------------------------------
# 1. Hessen (aus bestehender web/data/hessen/fragen.json)
# ---------------------------------------------------------------------------
def parse_hessen() -> dict:
    src = OUT_DIR / "hessen" / "fragen.json"
    loaded = json.loads(src.read_text(encoding="utf-8"))
    raw = loaded["fragen"] if isinstance(loaded, dict) else loaded
    kategorien = list(dict.fromkeys(q["kategorie"] for q in raw))
    hessen_pdf = ROOT_DIR / "fischerpruefungsfragen_und-antworten_hessen_mit_loesungen.pdf"
    katalog_datum = "2026-09-18"
    if hessen_pdf.exists():
        doc = pymupdf.open(hessen_pdf)
        katalog_datum = pdf_iso_date(doc) or katalog_datum
    return {
        "bundesland": "Hessen",
        "slug": "hessen",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": True,
        "katalog_version": katalog_datum,
        "katalog_datum": katalog_datum,
        "stand": "Bundeseinheitlicher Fragenkatalog + Hessen",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Hessisches Ministerium für Landwirtschaft und Umwelt / Verband Hessischer Fischer e.V.",
        "quelle": "https://landwirtschaft.hessen.de/sites/landwirtschaft.hessen.de/files/2025-06/fischerpruefungsfragen_und-antworten_hessen_mit_loesungen.pdf",
        "quellen": {
            "seite": "https://landwirtschaft.hessen.de/wasser/fischerei",
            "dateien": [
                {
                    "titel": "Fischerprüfungsfragen und -antworten Hessen mit Lösungen (PDF)",
                    "url": "https://landwirtschaft.hessen.de/sites/landwirtschaft.hessen.de/files/2025-06/fischerpruefungsfragen_und-antworten_hessen_mit_loesungen.pdf",
                    "typ": "pdf",
                }
            ],
        },
        "hinweis": "Offizieller Fragenkatalog für die staatliche Fischerprüfung in Hessen inkl. offizieller Antworten und Erklärungen.",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(raw),
        "kategorien": kategorien,
        "fragen": raw,
    }


# ---------------------------------------------------------------------------
# 2. Bayern
# ---------------------------------------------------------------------------
def parse_bayern() -> dict:
    pdf_bytes = fetch_bayern_pdf()
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    cat_map = {
        "1": "1. Fischkunde",
        "2": "2. Gewässerkunde",
        "3": "3. Schutz und Pflege der Fischgewässer, Fischhege",
        "4": "4. Fanggeräte, fischereiliche Praxis, Behandlung gefangener Fische",
        "5": "5. Einschlägige Rechtsvorschriften",
        "B1": "B1. Bildfragen – Gewässerkunde / Insektenlarven",
        "B2": "B2. Bildfragen – Fischkunde / Fischarten",
        "B3": "B3. Bildfragen – Fanggeräte",
        "B4": "B4. Bildfragen – Angelknoten",
    }

    # Default column x-ranges (from page 0), updated whenever a header row appears
    cols = {
        "sort": (0.0, 95.0),
        "ans": (95.0, 148.0),
        "frage": (148.0, 312.0),
        "a": (312.0, 476.0),
        "b": (476.0, 640.0),
        "c": (640.0, 1000.0),
    }

    entries = []
    cur = None

    def flush():
        nonlocal cur
        if cur is None:
            return
        prefix = cur["nummer"].split(".")[0]
        q_text = join_lines(cur["frage"])
        opt_a = join_lines(cur["a"]) or ("[Abbildung im Original-PDF]" if prefix.startswith("B") else "")
        opt_b = join_lines(cur["b"]) or ("[Abbildung im Original-PDF]" if prefix.startswith("B") else "")
        opt_c = join_lines(cur["c"]) or ("[Abbildung im Original-PDF]" if prefix.startswith("B") else "")
        ans = clean_ws(" ".join(cur["ans"])).lower()
        opts = {"a": opt_a, "b": opt_b, "c": opt_c}
        item = {
            "kategorie": cat_map.get(prefix, f"Sachgebiet {prefix}"),
            "nummer": cur["nummer"],
            "frage": q_text,
            "antwortmoeglichkeiten": opts,
            "richtige_antwort": ans if ans in opts else None,
            "richtige_antwort_text": opts.get(ans) if ans in opts else None,
        }
        if prefix.startswith("B"):
            item["enthaelt_bild"] = True
        entries.append(item)
        cur = None

    id_re = re.compile(r"^(B?\d\.\d+)$")

    for page in doc:
        # Use word-level extraction so adjacent cells never merge into one span
        words = []
        for w in page.get_text("words"):
            x0, y0, x1, y1, word = w[0], w[1], w[2], w[3], w[4].strip()
            if not word:
                continue
            if y0 < 52 or y0 > 550:  # title / footer Stand
                continue
            words.append((round(y0, 1), round(x0, 1), word))

        # Group words into horizontal visual lines (tolerance 3.5pt in y)
        words.sort(key=lambda item: (item[0], item[1]))
        raw_rows: list[list[tuple[float, float, str]]] = []
        for y, x, word in words:
            if not raw_rows or abs(y - raw_rows[-1][0][0]) > 3.5:
                raw_rows.append([(y, x, word)])
            else:
                raw_rows[-1].append((y, x, word))

        # Detect header row to adjust column boundaries (B1..B4 pages add a Bild column)
        hdr = {}
        for row in raw_rows:
            y_avg = row[0][0]
            if not (55 <= y_avg <= 85):
                continue
            row_sorted = sorted(row, key=lambda r: r[1])
            for idx, (_, x, word) in enumerate(row_sorted):
                if word == "Sortierung":
                    hdr["sort"] = x
                elif word == "Richtige":
                    hdr["ans"] = x
                elif word == "Frage":
                    hdr["frage"] = x
                elif word == "Antwort" and idx + 1 < len(row_sorted):
                    nxt = row_sorted[idx + 1][2]
                    if nxt == "A":
                        hdr["a"] = x
                    elif nxt == "B":
                        hdr["b"] = x
                    elif nxt == "C":
                        hdr["c"] = x
        if {"sort", "ans", "frage", "a", "b", "c"}.issubset(hdr):
            cols = {
                "sort": (0.0, hdr["ans"] - 5),
                "ans": (hdr["ans"] - 5, hdr["frage"] - 5 if hdr["frage"] - hdr["ans"] < 60 else hdr["ans"] + 45),
                "frage": (hdr["frage"] - 5, hdr["a"] - 5),
                "a": (hdr["a"] - 5, hdr["b"] - 5),
                "b": (hdr["b"] - 5, hdr["c"] - 5),
                "c": (hdr["c"] - 5, 1000.0),
            }

        for row in raw_rows:
            y_avg = row[0][0]
            row_sorted = sorted(row, key=lambda r: r[1])
            row_text = " ".join(t for _, _, t in row_sorted).strip()
            if y_avg < 90 and (
                "Sortierung" in row_text
                or "Antwort A" in row_text
                or row_text in ("Antwort", "Antwort Bild")
            ):
                continue
            if "©" in row_text:
                continue

            # Check if a new question starts in the sort column
            new_id = None
            for _, x, t in row_sorted:
                if cols["sort"][0] <= x < cols["sort"][1] and id_re.match(t):
                    new_id = t
                    break
            if new_id:
                flush()
                cur = {"nummer": new_id, "ans": [], "frage": [], "a": [], "b": [], "c": []}

            if cur is None:
                continue

            # Group words on this visual line by column, preserving word order within each column
            col_words: dict[str, list[str]] = {"ans": [], "frage": [], "a": [], "b": [], "c": []}
            for _, x, t in row_sorted:
                if cols["sort"][0] <= x < cols["sort"][1]:
                    continue
                elif cols["ans"][0] <= x < cols["ans"][1]:
                    col_words["ans"].append(t)
                elif cols["frage"][0] <= x < cols["frage"][1]:
                    col_words["frage"].append(t)
                elif cols["a"][0] <= x < cols["a"][1]:
                    col_words["a"].append(t)
                elif cols["b"][0] <= x < cols["b"][1]:
                    col_words["b"].append(t)
                elif cols["c"][0] <= x < cols["c"][1]:
                    col_words["c"].append(t)
            for key in ("ans", "frage", "a", "b", "c"):
                if col_words[key]:
                    cur[key].append(" ".join(col_words[key]))

    flush()
    kategorien = list(dict.fromkeys(q["kategorie"] for q in entries))
    katalog_datum = pdf_iso_date(doc) or "2026-03-11"
    return {
        "bundesland": "Bayern",
        "slug": "bayern",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": True,
        "katalog_version": "2026-03-11",
        "katalog_datum": katalog_datum,
        "stand": "11.03.2026",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Bayerische Landesanstalt für Landwirtschaft (LfL) – Institut für Fischerei",
        "quelle": "https://fischerpruefung-online.bayern.de/fprApp/verwaltung/Downloads",
        "quellen": {
            "seite": "https://fischerpruefung-online.bayern.de/fprApp/verwaltung/Downloads",
            "dateien": [
                {
                    "titel": "Prüfungsfragen der staatlichen Fischerprüfung Bayern 2026 (PDF, Stand: März 2026)",
                    "url": "https://fischerpruefung-online.bayern.de/fprApp/verwaltung/Downloads",
                    "typ": "pdf",
                    "hinweis": "Abruf über das JSF-Download-Formular auf der Download-Seite (kein statischer Direktlink).",
                }
            ],
        },
        "hinweis": "Offizieller Fragenkatalog der staatlichen Fischerprüfung Bayern 2026 inkl. offizieller richtiger Antworten.",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# 3. Brandenburg (Antwort A ist laut amtlichem Portal stets richtig!)
# ---------------------------------------------------------------------------
def parse_brandenburg() -> dict:
    url = "https://fischereischeintest.brandenburg.de/documents/23225194/23226566/Pr%C3%BCfungsfragen.pdf/677a859c-a277-5b87-d027-ea34b2f6378e"
    pdf_bytes = fetch_cached(url, "brandenburg.pdf")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    sg_names = {
        "I": "I. Fischkunde und -hege",
        "II": "II. Pflege der Fischgewässer",
        "III": "III. Fanggeräte und deren Gebrauch",
        "IV": "IV. Behandlung der gefangenen Fische",
        "V": "V. Einschlägige Rechtsvorschriften",
    }

    entries = []
    cur = None

    def bb_join_words(parts: list[str]) -> str:
        """Join Brandenburg fragments, repairing hyphenated breaks and mid-word column wraps."""
        out = ""
        for raw in parts:
            p = clean_ws(raw)
            if not p:
                continue
            if not out:
                out = p
            elif out.endswith("-") and len(out) >= 2 and out[-2].isalpha() and p[0].islower():
                out = out + p
            else:
                out = out + " " + p
        return out.strip()

    def flush():
        nonlocal cur
        if cur is None:
            return
        sg = clean_ws(" ".join(cur["sg"]))
        lfd = clean_ws(" ".join(cur["lfd"]))
        frage = bb_join_words(cur["frage"])
        opt_a = bb_join_words(cur["a"])
        opt_b = bb_join_words(cur["b"])
        opt_c = bb_join_words(cur["c"])
        try:
            num = int(lfd)
        except ValueError:
            num = lfd
        entries.append(
            {
                "kategorie": sg_names.get(sg, f"Sachgebiet {sg}"),
                "nummer": num,
                "unterkategorie": clean_ws(" ".join(cur["usg"])) or None,
                "fachgebietsnummer": clean_ws(" ".join(cur["fnr"])) or None,
                "frage": frage,
                "antwortmoeglichkeiten": {"a": opt_a, "b": opt_b, "c": opt_c},
                "richtige_antwort": "a",
                "richtige_antwort_text": opt_a,
            }
        )
        cur = None

    def col_for_y(y0: float) -> str:
        if y0 >= 800:
            return "sg"
        if y0 >= 782:
            return "usg"
        if y0 >= 755:
            return "fnr"
        if y0 >= 727:
            return "lfd"
        if y0 >= 415:
            return "frage"
        if y0 >= 294.3:
            return "a"
        if y0 >= 179.0:
            return "b"
        return "c"

    # Pages 1..42 (page 0 is Erläuterungen); rotated 90 deg:
    # rows progress in +x, words within a line progress in -y.
    for p_idx in range(1, len(doc)):
        page = doc[p_idx]
        raw_words = page.get_text("words")

        # Find header row x coordinate dynamically via '6*' (shifted-glyph 'SG')
        hdr_xs = [w[0] for w in raw_words if w[4] in ("6*", "SG") and w[1] >= 800]
        min_data_x = (max(hdr_xs) + 6.0) if hdr_xs else 40.0

        # Deduplicate pseudo-bold overprinted words in Antwort A
        seen_words: set[tuple[int, int, str]] = set()
        words = []
        for w in raw_words:
            x0, y0, x1, y1, word = w[0], w[1], w[2], w[3], w[4].strip()
            if not word or x0 < min_data_x or y0 > 820:
                continue
            if x0 > 530 and word in ("Seite", "von", str(p_idx), "42"):
                continue
            dedup_key = (round(x0 / 2.0), round(y0 / 4.0), word)
            if dedup_key in seen_words:
                continue
            seen_words.add(dedup_key)
            words.append((round(x0, 1), round(y0, 1), round(y1, 1), word))

        # Each question has an anchor in the SG column (y0 >= 800, word in sg_names).
        anchors = sorted(
            [(x0, word) for x0, y0, _, word in words if y0 >= 800 and word in sg_names],
            key=lambda a: a[0],
        )
        # Deduplicate anchors on the same x within 4pt
        uniq_anchors: list[tuple[float, str]] = []
        for ax, asg in anchors:
            if not uniq_anchors or ax - uniq_anchors[-1][0] > 4.0:
                uniq_anchors.append((ax, asg))

        for a_idx, (ax, asg) in enumerate(uniq_anchors):
            x_min = ax - 4.5
            x_max = uniq_anchors[a_idx + 1][0] - 4.5 if a_idx + 1 < len(uniq_anchors) else 1000.0
            q_words = [w for w in words if x_min <= w[0] < x_max]
            cur = {"sg": [], "usg": [], "fnr": [], "lfd": [], "frage": [], "a": [], "b": [], "c": []}

            # Within each column, group words into visual lines (dx <= 4.5pt) sorted by x asc, -y1 asc
            by_col: dict[str, list[tuple[float, float, float, str]]] = {k: [] for k in cur}
            for x0, y0, y1, word in q_words:
                by_col[col_for_y(y0)].append((x0, y0, y1, word))

            for col_name, cwords in by_col.items():
                if not cwords:
                    continue
                cwords.sort(key=lambda item: (item[0], -item[2]))
                clines: list[list[tuple[float, float, float, str]]] = []
                for item in cwords:
                    if not clines or abs(item[0] - clines[-1][0][0]) > 4.5:
                        clines.append([item])
                    else:
                        clines[-1].append(item)
                for cline in clines:
                    cline.sort(key=lambda item: -item[2])
                    cur[col_name].append(" ".join(item[3] for item in cline))

            flush()
    kategorien = list(dict.fromkeys(q["kategorie"] for q in entries))
    katalog_datum = pdf_iso_date(doc) or "2025-12-01"
    return {
        "bundesland": "Brandenburg",
        "slug": "brandenburg",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": True,
        "katalog_version": "2010-01",
        "katalog_datum": katalog_datum,
        "stand": "Januar 2010 (PDF geändert 01.12.2025)",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Oberste Fischereibehörde des Landes Brandenburg (fischereischeintest.brandenburg.de)",
        "quelle": url,
        "quellen": {
            "seite": "https://fischereischeintest.brandenburg.de/",
            "dateien": [
                {
                    "titel": "Prüfungsfragen Brandenburg (PDF)",
                    "url": url,
                    "typ": "pdf",
                }
            ],
        },
        "hinweis": "Offizieller Fragenpool des Landes Brandenburg. Laut amtlichem Hinweis im Portal ist im veröffentlichten Fragenkatalog stets Antwort A die richtige Antwort.",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# (Hamburg wird aufgrund des ausdrücklichen Urheberrechtsvorbehalts des
# Anglerverband Hamburg e.V. nicht als Fragenkatalog übernommen; siehe UNAVAILABLE_STATES.)


# ---------------------------------------------------------------------------
# 5. Mecklenburg-Vorpommern (5 PDFs ohne offizielle Lösungen)
# ---------------------------------------------------------------------------
def parse_mecklenburg_vorpommern() -> dict:
    files = [
        ("Allgemeine Fischkunde", "FSP_MV_allgFischkunde2021.pdf"),
        ("Besondere Fischkunde", "FSP_MV_besFischkunde2021.pdf"),
        ("Gewässerkunde", "FSP_MV_Gewaesserkunde2021.pdf"),
        ("Gerätekunde", "FSP_MV_Geraetekunde2021.pdf"),
        ("Rechtskunde", "FSP_MV_Rechtskunde2021.pdf"),
    ]
    base_url = "https://www.lallf.de/fileadmin/media/PDF/fischer/2_Merkblaetter/"
    entries = []
    pdf_dates = []

    opt_re = re.compile(r"^([abc])(?:\)|\s{2,})\s*(.*)$")
    skip_substrings = (
        "Landesamt für Landwirtschaft",
        "Fischereischeinprüfungsfragen",
        "sicherheit und Fischerei",
        "Stand:",
        "Stand :",
        "Abteilung Fischerei",
        "Komplex:",
    )

    for cat_name, fn in files:
        pdf_bytes = fetch_cached(base_url + fn, f"mv_{fn}")
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        if d_iso := pdf_iso_date(doc):
            pdf_dates.append(d_iso)
        lines = []
        for page in doc:
            for raw_line in page.get_text("text").splitlines():
                t = clean_ws(raw_line)
                if not t:
                    continue
                if any(s in t for s in skip_substrings):
                    continue
                if re.match(r"^Seite\s+\d+\s+von\s+\d+$", t):
                    continue
                lines.append(t)

        q_buf: list[str] = []
        opts: dict[str, list[str]] = {}
        cur_opt: str | None = None
        q_idx = 0

        def flush_mv():
            nonlocal q_buf, opts, cur_opt, q_idx
            if q_buf and all(k in opts for k in ("a", "b", "c")):
                q_idx += 1
                entries.append(
                    {
                        "kategorie": cat_name,
                        "nummer": q_idx,
                        "frage": join_lines(q_buf),
                        "antwortmoeglichkeiten": {
                            "a": join_lines(opts["a"]),
                            "b": join_lines(opts["b"]),
                            "c": join_lines(opts["c"]),
                        },
                        "richtige_antwort": None,
                        "richtige_antwort_text": None,
                    }
                )
            q_buf = []
            opts = {}
            cur_opt = None

        for t in lines:
            m_opt = opt_re.match(t)
            # In MV allgFischkunde we saw span 'b' on its own line when followed by 9pt text
            if not m_opt and t in ("a", "b", "c"):
                m_opt = (t, "")
            else:
                m_opt = (m_opt.group(1), m_opt.group(2)) if m_opt else None

            if m_opt:
                letter, rest = m_opt
                if letter == "a" and cur_opt == "c":
                    # Should not normally happen without a question in between, but guard
                    pass
                cur_opt = letter
                opts[letter] = [rest] if rest else []
            else:
                if cur_opt == "c":
                    # Either continuation of option c OR start of next question!
                    # Heuristic: if question starts (capital letter / question words) AND option c already ended with punctuation or looks complete?
                    # Even better: check line x-coord? No, text-based: if `c` has text and line ends with '?' or ':' or is next question.
                    # Wait: let's handle continuation of 'c' vs next question cleanly using font/indent via dict!
                    pass

        # Re-parse using exact span indentation/vertical gap so multi-line option c never collides with next question!
        entries_cat = []
        spans_all = []
        for p_idx, page in enumerate(doc):
            for b in page.get_text("dict")["blocks"]:
                for l in b.get("lines", []):
                    line_txt = clean_ws("".join(s["text"] for s in l["spans"]))
                    if not line_txt:
                        continue
                    if any(s in line_txt for s in skip_substrings):
                        continue
                    if re.match(r"^Seite\s+\d+\s+von\s+\d+$", line_txt):
                        continue
                    y0 = l["bbox"][1]
                    if y0 < 95:  # Header area on MV pages is always < 95pt!
                        continue
                    x0 = l["bbox"][0]
                    spans_all.append((p_idx, round(y0, 1), round(x0, 1), line_txt))

        # Group by vertical gap: blank lines separate questions in MV PDFs!
        blocks_mv = []
        cur_block = []
        for item in spans_all:
            if not cur_block:
                cur_block.append(item)
            else:
                prev = cur_block[-1]
                # Normal line spacing inside a question is ~11-15pt; between questions >= 20pt; or page break
                if item[0] == prev[0] and (item[1] - prev[1]) <= 18.5:
                    cur_block.append(item)
                elif item[0] != prev[0]:
                    # Across page break: if new page starts with 'a', 'b', 'c' or lowercase/no-opt-yet, check!
                    if re.match(r"^(?:[abc]\)|[abc]\s|[abc]$)", item[3]):
                        cur_block.append(item)
                    elif prev[3].endswith(("?", ":")) and not any(re.match(r"^a(?:\)|\s|$)", x[3]) for x in cur_block):
                        cur_block.append(item)
                    else:
                        blocks_mv.append(cur_block)
                        cur_block = [item]
                else:
                    blocks_mv.append(cur_block)
                    cur_block = [item]
        if cur_block:
            blocks_mv.append(cur_block)

        # Merge blocks where a block only contains options (split across page break or spacing) into previous block
        merged_blocks = []
        for blk in blocks_mv:
            texts = [x[3] for x in blk]
            starts_with_opt = bool(re.match(r"^(?:[bc]\)|[bc]\s|[bc]$|a\)|a\s|a$)", texts[0]))
            if starts_with_opt and merged_blocks:
                merged_blocks[-1].extend(blk)
            elif merged_blocks and not any(re.match(r"^(?:a\)|a\s|a$)", x[3]) for x in merged_blocks[-1]):
                merged_blocks[-1].extend(blk)
            else:
                merged_blocks.append(blk)

        q_num = 0
        for blk in merged_blocks:
            qb, ob, co = [], {}, None
            for _, _, _, txt in blk:
                m_o = re.match(r"^([abc])(?:\)\s*|\s+)(.*)$", txt)
                if not m_o and txt in ("a", "b", "c"):
                    co = txt
                    ob.setdefault(co, [])
                elif m_o and (co is not None or m_o.group(1) == "a"):
                    co = m_o.group(1)
                    ob.setdefault(co, [])
                    if m_o.group(2):
                        ob[co].append(m_o.group(2))
                elif co is None:
                    qb.append(txt)
                else:
                    ob[co].append(txt)
            if qb and all(k in ob for k in ("a", "b", "c")):
                q_num += 1
                entries_cat.append(
                    {
                        "kategorie": cat_name,
                        "nummer": q_num,
                        "frage": join_lines(qb),
                        "antwortmoeglichkeiten": {
                            "a": join_lines(ob["a"]),
                            "b": join_lines(ob["b"]),
                            "c": join_lines(ob["c"]),
                        },
                        "richtige_antwort": None,
                        "richtige_antwort_text": None,
                    }
                )
        entries.extend(entries_cat)

    kategorien = [cat for cat, _ in files]
    katalog_datum = max(pdf_dates) if pdf_dates else "2021-07-01"
    return {
        "bundesland": "Mecklenburg-Vorpommern",
        "slug": "mecklenburg-vorpommern",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": False,
        "katalog_version": "2021-07-01",
        "katalog_datum": katalog_datum,
        "stand": "01.07.2021",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Landesamt für Landwirtschaft, Lebensmittelsicherheit und Fischerei Mecklenburg-Vorpommern (LALLF)",
        "quelle": "https://www.lallf.de/fischerei/fischereischein/fischereischeinpruefung/",
        "quellen": {
            "seite": "https://www.lallf.de/fischerei/fischereischein/fischereischeinpruefung/",
            "dateien": [
                {
                    "titel": f"Fischereischeinprüfungsfragen M-V – {cat} (PDF)",
                    "url": base_url + fn,
                    "typ": "pdf",
                }
                for cat, fn in files
            ],
        },
        "hinweis": "Offizieller Fragenkatalog des LALLF Mecklenburg-Vorpommern. Das Landesamt veröffentlicht die amtlichen Prüfungsfragen ohne Lösungsschlüssel.",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# 6. Nordrhein-Westfalen (Anlage 1 ohne Lösungen)
# ---------------------------------------------------------------------------
def parse_nrw() -> dict:
    url = "https://www.fischereiverband-nrw.de/content/gesetze/fischerpruefung_anlage_1.pdf"
    pdf_bytes = fetch_cached(url, "nrw_anlage_1.pdf")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    cat_re = re.compile(r"^([A-F])\.\s+([A-ZÄÖÜ].*)$")
    q_re = re.compile(r"^(\d+)\.\s+(.*)$")
    opt_re = re.compile(r"^([abc])\)\s*(.*)$")

    cur_cat = "A. ALLGEMEINE FISCHKUNDE"
    entries = []
    cur_q = None
    cur_opt = None

    def flush_nrw():
        nonlocal cur_q, cur_opt
        if cur_q and all(k in cur_q["opts"] for k in ("a", "b", "c")):
            entries.append(
                {
                    "kategorie": cur_q["kategorie"],
                    "nummer": cur_q["nummer"],
                    "frage": join_lines(cur_q["frage"]),
                    "antwortmoeglichkeiten": {
                        "a": join_lines(cur_q["opts"]["a"]),
                        "b": join_lines(cur_q["opts"]["b"]),
                        "c": join_lines(cur_q["opts"]["c"]),
                    },
                    "richtige_antwort": None,
                    "richtige_antwort_text": None,
                }
            )
        cur_q = None
        cur_opt = None

    for page in doc:
        for raw_line in page.get_text("text").splitlines():
            t = clean_ws(raw_line)
            if not t:
                continue
            if t in ("Anlage 1", "Fischerprüfung", "Prüfungsfragen"):
                continue
            if re.match(r"^\d{1,2}$", t):  # isolated page number
                continue

            m_cat = cat_re.match(t)
            if m_cat:
                flush_nrw()
                cur_cat = f"{m_cat.group(1)}. {m_cat.group(2)}"
                continue

            m_q = q_re.match(t)
            if m_q:
                flush_nrw()
                cur_q = {"kategorie": cur_cat, "nummer": int(m_q.group(1)), "frage": [m_q.group(2)], "opts": {}}
                cur_opt = None
                continue

            m_opt = opt_re.match(t)
            if m_opt and cur_q is not None:
                cur_opt = m_opt.group(1)
                cur_q["opts"][cur_opt] = [m_opt.group(2)] if m_opt.group(2) else []
                continue

            if cur_q is not None:
                if cur_opt is not None:
                    cur_q["opts"][cur_opt].append(t)
                else:
                    cur_q["frage"].append(t)

    flush_nrw()
    kategorien = list(dict.fromkeys(q["kategorie"] for q in entries))
    katalog_datum = pdf_iso_date(doc) or "2014-09-09"
    return {
        "bundesland": "Nordrhein-Westfalen",
        "slug": "nordrhein-westfalen",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": False,
        "katalog_version": katalog_datum,
        "katalog_datum": katalog_datum,
        "stand": "Anlage 1 zur Fischerprüfungsordnung NRW",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Ministerium für Landwirtschaft und Verbraucherschutz NRW / Fischereiverband NRW e.V.",
        "quelle": url,
        "quellen": {
            "seite": "https://www.fischereiverband-nrw.de/content/gesetze/fischerpruefung.php",
            "dateien": [
                {
                    "titel": "Anlage 1 zur Fischerprüfungsordnung NRW – Prüfungsfragen (PDF)",
                    "url": url,
                    "typ": "pdf",
                }
            ],
        },
        "hinweis": "Amtlicher Fragenkatalog (Anlage 1 zur Fischerprüfungsverordnung NRW). Offiziell ohne Lösungsschlüssel veröffentlicht.",
        "lizenz_hinweis": NRW_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# 7. Saarland (ohne Lösungen)
# ---------------------------------------------------------------------------
def parse_saarland() -> dict:
    url = "https://www.fischereiverband-saar.de/wp-content/uploads/2023/05/03-Lernfrage-zur-saarlaendischen-Fischerpruefung.pdf"
    pdf_bytes = fetch_cached(url, "saarland.pdf")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    cat_names = {
        "1": "1. Allgemeine Fischkunde",
        "2": "2. Besondere Fischkunde",
        "3": "3. Gerätekunde",
        "4": "4. Gesetzeskunde",
        "5": "5. Gewässerkunde",
    }

    q_re = re.compile(r"^Frage\s+(\d+\.\d+)$")
    opt_re = re.compile(r"^([abc])\)\s*(.*)$")

    entries = []
    cur_q = None
    cur_opt = None

    def flush_sl():
        nonlocal cur_q, cur_opt
        if cur_q and all(k in cur_q["opts"] for k in ("a", "b", "c")):
            major = cur_q["nummer"].split(".")[0]
            entries.append(
                {
                    "kategorie": cat_names.get(major, f"Sachgebiet {major}"),
                    "nummer": cur_q["nummer"],
                    "frage": join_lines(cur_q["frage"]),
                    "antwortmoeglichkeiten": {
                        "a": join_lines(cur_q["opts"]["a"]),
                        "b": join_lines(cur_q["opts"]["b"]),
                        "c": join_lines(cur_q["opts"]["c"]),
                    },
                    "richtige_antwort": None,
                    "richtige_antwort_text": None,
                }
            )
        cur_q = None
        cur_opt = None

    for page in doc:
        for raw_line in page.get_text("text").splitlines():
            t = clean_ws(raw_line)
            if not t:
                continue
            if t in (
                "Fischerprüfung im Saarland – Lernfragen",
                "Fischerprüfung im Saarland – Prüfungsfragen",
                "Allgemeine Fischkunde",
                "Besondere Fischkunde",
                "Gerätekunde",
                "Gesetzeskunde",
                "Gewässerkunde",
            ):
                continue
            if re.match(r"^\d{1,2}$", t):
                continue

            m_q = q_re.match(t)
            if m_q:
                flush_sl()
                cur_q = {"nummer": m_q.group(1), "frage": [], "opts": {}}
                cur_opt = None
                continue

            m_opt = opt_re.match(t)
            if m_opt and cur_q is not None:
                cur_opt = m_opt.group(1)
                cur_q["opts"][cur_opt] = [m_opt.group(2)] if m_opt.group(2) else []
                continue

            if cur_q is not None:
                if cur_opt is not None:
                    cur_q["opts"][cur_opt].append(t)
                else:
                    cur_q["frage"].append(t)

    flush_sl()
    kategorien = list(dict.fromkeys(q["kategorie"] for q in entries))
    katalog_datum = pdf_iso_date(doc) or "2023-03-29"
    return {
        "bundesland": "Saarland",
        "slug": "saarland",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": False,
        "katalog_version": "2023-05",
        "katalog_datum": katalog_datum,
        "stand": "05/2023",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Fischereiverband Saar (FVS) – Körperschaft des öffentlichen Rechts",
        "quelle": url,
        "quellen": {
            "seite": "https://www.fischereiverband-saar.de/fischerpruefung/",
            "dateien": [
                {
                    "titel": "Lernfragen zur saarländischen Fischerprüfung (PDF)",
                    "url": url,
                    "typ": "pdf",
                }
            ],
        },
        "hinweis": "Offizieller Fragenkatalog für die Fischerprüfung im Saarland. Vom Fischereiverband Saar ohne Musterlösungen veröffentlicht.",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# 8. Sachsen (5 PDFs mit Häkchen-Grafik als Lösungsmarkierung)
# ---------------------------------------------------------------------------
def parse_sachsen() -> dict:
    files = [
        ("1. Allgemeine Fischkunde", "SN_Pruefungsfragen_2025_SG_1_Allgemeine_Fischkunde_218.pdf"),
        ("2. Spezielle Fischkunde", "SN_Pruefungsfragen_2025_SG_2_Spezielle_Fischkunde_219.pdf"),
        ("3. Gewässerkunde", "SN_Pruefungsfragen_2025_SG_3_Gewaesserkunde_187.pdf"),
        ("4. Gerätekunde", "SN_Pruefungsfragen_2025_SG_4_Geraetekunde_164.pdf"),
        ("5. Gesetzeskunde", "SN_Pruefungsfragen_2025_SG_5_Gesetzeskunde_239.pdf"),
    ]
    base_url = "https://www.fischerei.sachsen.de/download/"
    entries = []
    pdf_dates = []
    num_map = {"1.": "a", "2.": "b", "3.": "c"}

    for cat_name, fn in files:
        pdf_bytes = fetch_cached(base_url + fn, f"sachsen_{fn}")
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        if d_iso := pdf_iso_date(doc):
            pdf_dates.append(d_iso)

        # Concatenate pages onto a virtual continuous vertical axis (vy = page_idx * 1000 + y)
        # so cards whose header sits at the bottom of a page cleanly include their body on the next page.
        all_lines = []
        all_checks = []
        all_content_imgs = []
        for p_idx, page in enumerate(doc):
            y_off = p_idx * 1000.0
            for im in page.get_image_info():
                if im["width"] == 16 and im["height"] == 16:
                    all_checks.append(y_off + (im["bbox"][1] + im["bbox"][3]) / 2)
                elif im["width"] > 20 and not (im["bbox"][0] > 680 and im["bbox"][1] < 90):
                    all_content_imgs.append(y_off + im["bbox"][1])

            for b in page.get_text("dict")["blocks"]:
                for l in b.get("lines", []):
                    t = clean_ws("".join(s["text"] for s in l["spans"]))
                    if not t:
                        continue
                    if t.startswith(("Seite ", "Fragen für die", "Bearbeitungsstand")):
                        continue
                    x0, y0, _, y1 = l["bbox"]
                    all_lines.append((y_off + round(y0, 1), round(x0, 1), y_off + round(y1, 1), t))

        all_lines.sort(key=lambda item: (item[0], item[1]))
        hdr_ys = [vy0 for vy0, _, _, t in all_lines if t == "Frage/Antworten"]

        for idx, hy in enumerate(hdr_ys):
            next_hy = hdr_ys[idx + 1] if idx + 1 < len(hdr_ys) else float("inf")
            card = [(vy0, x0, vy1, t) for vy0, x0, vy1, t in all_lines if hy + 5 < vy0 < next_hy - 2]

            qid = None
            q_lines = []
            opts = {}
            opt_ys = {}
            cur_opt = None
            has_img = any(hy < im_vy < next_hy for im_vy in all_content_imgs)

            for vy0, x0, vy1, t in card:
                if x0 < 98 and t.isdigit() and qid is None:
                    qid = int(t)
                elif x0 >= 740 and t in ("ja", "nein"):
                    continue
                elif 95 <= x0 <= 112 and t in num_map:
                    cur_opt = num_map[t]
                    opts[cur_opt] = []
                    opt_ys[cur_opt] = (vy0 + vy1) / 2
                elif cur_opt is not None and x0 >= 110:
                    opts[cur_opt].append(t)
                elif x0 >= 110:
                    m_inline = re.match(r"^([123]\.)\s+(.*)$", t)
                    if m_inline and x0 < 112:
                        cur_opt = num_map[m_inline.group(1)]
                        opts[cur_opt] = [m_inline.group(2)]
                        opt_ys[cur_opt] = (vy0 + vy1) / 2
                    else:
                        q_lines.append(t)
                elif x0 >= 95:
                    m_inline = re.match(r"^([123]\.)\s+(.*)$", t)
                    if m_inline:
                        cur_opt = num_map[m_inline.group(1)]
                        opts[cur_opt] = [m_inline.group(2)]
                        opt_ys[cur_opt] = (vy0 + vy1) / 2

            card_checks = [cy for cy in all_checks if hy < cy < next_hy]
            ans = None
            if card_checks and opt_ys:
                cy = card_checks[0]
                ans = min(opt_ys.keys(), key=lambda k: abs(opt_ys[k] - cy))

            opt_dict = {
                k: (join_lines(opts.get(k, [])) or ("[Abbildung im Original-PDF]" if has_img else ""))
                for k in ("a", "b", "c")
            }
            item = {
                "kategorie": cat_name,
                "nummer": qid,
                "frage": join_lines(q_lines),
                "antwortmoeglichkeiten": opt_dict,
                "richtige_antwort": ans,
                "richtige_antwort_text": opt_dict.get(ans) if ans else None,
            }
            if has_img:
                item["enthaelt_bild"] = True
            entries.append(item)

    kategorien = [cat for cat, _ in files]
    katalog_datum = max(pdf_dates) if pdf_dates else "2025-07-08"
    return {
        "bundesland": "Sachsen",
        "slug": "sachsen",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": True,
        "katalog_version": "2025-06",
        "katalog_datum": katalog_datum,
        "stand": "06/2025",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Sächsisches Landesamt für Umwelt, Landwirtschaft und Geologie (LfULG) – Referat Fischerei",
        "quelle": "https://www.fischerei.sachsen.de/fischereischein-lehrgang-pruefung-3995.html",
        "quellen": {
            "seite": "https://www.fischerei.sachsen.de/fischereischein-lehrgang-pruefung-3995.html",
            "dateien": [
                {
                    "titel": f"Prüfungsfragen Sachsen 2025 – {cat} (PDF)",
                    "url": base_url + fn,
                    "typ": "pdf",
                }
                for cat, fn in files
            ],
        },
        "hinweis": "Offizieller Fragenkatalog für die fischereiliche Sachkundeprüfung des Freistaates Sachsen (Bearbeitungsstand 06/2025) inkl. offizieller richtiger Antworten (Häkchen-Markierung).",
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# 9. Schleswig-Holstein (Bundeseinheitlicher Katalog 10/2023 + SH 01/2026, ohne Lösungen)
# ---------------------------------------------------------------------------
def parse_schleswig_holstein() -> dict:
    url = "https://www.schleswig-holstein.de/DE/fachinhalte/F/fischerei/Downloads/pruefungsfragen_fischereischein_neu_ab_2023.pdf?__blob=publicationFile&v=6"
    pdf_bytes = fetch_cached(url, "schleswig_holstein.pdf")
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")

    q_re = re.compile(r"^(\d+)\.\s*(.*)$")
    opt_re = re.compile(r"^([abc])\)\s*(.*)$")

    cur_cat = "Allgemeine Fischkunde (AFk)"
    entries = []
    cur_q = None
    cur_opt = None

    def flush_sh():
        nonlocal cur_q, cur_opt
        if cur_q and all(k in cur_q["opts"] for k in ("a", "b", "c")):
            entries.append(
                {
                    "kategorie": cur_q["kategorie"],
                    "nummer": cur_q["nummer"],
                    "frage": join_lines(cur_q["frage"]),
                    "antwortmoeglichkeiten": {
                        "a": join_lines(cur_q["opts"]["a"]),
                        "b": join_lines(cur_q["opts"]["b"]),
                        "c": join_lines(cur_q["opts"]["c"]),
                    },
                    "richtige_antwort": None,
                    "richtige_antwort_text": None,
                }
            )
        cur_q = None
        cur_opt = None

    for page in doc:
        # Extract visual lines with font/size to recognize Bold headings and page numbers reliably
        visual_lines = []
        for b in page.get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                txt = clean_ws("".join(s["text"] for s in l["spans"]))
                if not txt:
                    continue
                fonts = [s["font"] for s in l["spans"] if s["text"].strip()]
                sizes = [s["size"] for s in l["spans"] if s["text"].strip()]
                y0 = l["bbox"][1]
                x0 = l["bbox"][0]
                is_bold = any("Bold" in f for f in fonts)
                max_sz = max(sizes) if sizes else 10.0
                visual_lines.append((round(y0, 1), round(x0, 1), is_bold, max_sz, txt))
        visual_lines.sort(key=lambda item: (item[0], item[1]))

        # Merge same-y tokens (e.g. '1.' at x=70.9 and 'Anhand...' at x=92.2)
        merged_lines = []
        for y0, x0, is_bold, max_sz, txt in visual_lines:
            # Skip running header and top page number
            if y0 < 65 and ("Fragenkatalog der Fischereischeinprüfung" in txt or "landesspezifische Fragen" in txt):
                continue
            if (y0 < 95 or y0 > 760) and re.match(r"^\d{1,2}$", txt) and max_sz >= 10.5 and not is_bold:
                continue
            if not merged_lines or abs(y0 - merged_lines[-1][0]) > 3.5:
                merged_lines.append([y0, x0, is_bold, max_sz, txt])
            else:
                merged_lines[-1][2] = merged_lines[-1][2] or is_bold
                merged_lines[-1][3] = max(merged_lines[-1][3], max_sz)
                merged_lines[-1][4] += " " + txt

        for _, _, is_bold, max_sz, t in merged_lines:
            if "Bildnachweis" in t or "©" in t or "ILLUSTRATION" in t:
                continue
            if is_bold and max_sz >= 11.0 and not q_re.match(t) and not opt_re.match(t):
                flush_sh()
                cur_cat = t
                continue

            m_q = q_re.match(t)
            if m_q:
                flush_sh()
                cur_q = {"kategorie": cur_cat, "nummer": int(m_q.group(1)), "frage": [m_q.group(2)], "opts": {}}
                cur_opt = None
                continue

            m_opt = opt_re.match(t)
            if m_opt and cur_q is not None:
                cur_opt = m_opt.group(1)
                cur_q["opts"][cur_opt] = [m_opt.group(2)] if m_opt.group(2) else []
                continue

            if cur_q is not None:
                if cur_opt is not None:
                    cur_q["opts"][cur_opt].append(t)
                else:
                    cur_q["frage"].append(t)

    flush_sh()
    kategorien = list(dict.fromkeys(q["kategorie"] for q in entries))
    katalog_datum = pdf_iso_date(doc) or "2026-02-05"
    return {
        "bundesland": "Schleswig-Holstein",
        "slug": "schleswig-holstein",
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": True,
        "status": "oeffentlich_zugaenglich",
        "loesungen_enthalten": False,
        "katalog_version": "2026-01",
        "katalog_datum": katalog_datum,
        "stand": "Bundeseinheitlicher Fragenkatalog (10/2023) + Landesspezifische Fragen SH (01/2026)",
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": "Ministerium für Landwirtschaft, ländliche Räume, Europa und Verbraucherschutz Schleswig-Holstein",
        "quelle": url,
        "quellen": {
            "seite": "https://www.schleswig-holstein.de/DE/fachinhalte/F/fischerei/Startseite_Box_Recht_Infos.html",
            "dateien": [
                {
                    "titel": "Fragenkatalog der Fischereischeinprüfung Schleswig-Holstein (PDF)",
                    "url": url,
                    "typ": "pdf",
                }
            ],
        },
        "hinweis": "Offizieller Fragenkatalog des Landes Schleswig-Holstein. Das Land veröffentlicht das amtliche PDF ohne Lösungsschlüssel.",
        "lizenz_hinweis": SH_WERK_HINWEIS,
        "anzahl_fragen": len(entries),
        "kategorien": kategorien,
        "fragen": entries,
    }


# ---------------------------------------------------------------------------
# Nicht öffentlich zugängliche Bundesländer (7 Bundesländer)
# ---------------------------------------------------------------------------
UNAVAILABLE_STATES = [
    {
        "bundesland": "Baden-Württemberg",
        "slug": "baden-wuerttemberg",
        "zustaendige_stelle": "Landesfischereiverband Baden-Württemberg e.V. (LFVBW) / Ministerium für Ernährung, Ländlichen Raum und Verbraucherschutz",
        "quelle": "https://shop-lfvbw.de/",
        "hinweis": "Der offizielle Fragenkatalog für die staatliche Fischerprüfung in Baden-Württemberg ist öffentlich nicht frei zugänglich. Er ist urheberrechtlich geschützt und wird vom Landesfischereiverband Baden-Württemberg e.V. (LFVBW) ausschließlich kostenpflichtig bzw. im Rahmen anerkannter Vorbereitungslehrgänge bereitgestellt.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 816, "pruefungsfragen": 60, "sachgebiete": 5},
    },
    {
        "bundesland": "Berlin",
        "slug": "berlin",
        "zustaendige_stelle": "Fischereiamt Berlin / Landesanglerverband Berlin e.V.",
        "quelle": "https://www.berlin.de/fischereiamt/",
        "hinweis": "Der offizielle Fragenkatalog für die Anglerprüfung in Berlin ist öffentlich nicht frei als Datei zugänglich. Das Fischereiamt Berlin veröffentlicht keinen kostenfreien Download; die Prüfungsfragen werden über zugelassene Verbände und Vorbereitungslehrgänge bereitgestellt.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 360, "pruefungsfragen": 60, "sachgebiete": 6},
    },
    {
        "bundesland": "Bremen",
        "slug": "bremen",
        "zustaendige_stelle": "Landesfischereiverband Bremen e.V.",
        "quelle": "https://www.lfvbremen.de/",
        "hinweis": "Der offizielle Fragenkatalog für die Fischerprüfung im Land Bremen ist öffentlich nicht frei als Datei zugänglich. Es existiert kein kostenloser öffentlicher Download; die Unterlagen werden über anerkannte Vorbereitungslehrgänge ausgegeben.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 360, "pruefungsfragen": 60, "sachgebiete": 6},
    },
    {
        "bundesland": "Hamburg",
        "slug": "hamburg",
        "status": "urheberrechtlich_geschuetzt",
        "zustaendige_stelle": "Anglerverband Hamburg e.V. (im Auftrag der Behörde für Umwelt, Klima, Energie und Agrarwirtschaft)",
        "quelle": "https://anglerverband-hh.de/angelpruefung/handbuch-pruefungsvorbereitung",
        "dateien": [
            {
                "titel": "Der Weg zur Angelprüfung – Offizielle Prüfungsfragen Hamburg (PDF, nur zur eigenen Ansicht auf der Verbandsseite)",
                "url": "https://anglerverband-hh.de/images/pdf/Pruefungsvorbereitung_2020-11-10.pdf",
                "typ": "pdf",
            }
        ],
        "hinweis": "Das Handbuch mit den Prüfungsfragen ist beim Anglerverband Hamburg e.V. zwar online abrufbar, enthält jedoch einen ausdrücklichen Urheberrechtsvorbehalt („Nachdruck, Vervielfältigung oder digitale Nutzung nur mit Genehmigung des Anglerverband Hamburg e.V.“). Die Fragen werden daher ohne Genehmigung nicht in dieses Repository übernommen.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 368, "pruefungsfragen": 60, "sachgebiete": 6},
    },
    {
        "bundesland": "Niedersachsen",
        "slug": "niedersachsen",
        "zustaendige_stelle": "Anglerverband Niedersachsen e.V. (AVN) / Landesfischereiverband Weser-Ems e.V.",
        "quelle": "https://www.av-nds.de/",
        "hinweis": "Der offizielle Fragenkatalog für die Fischerprüfung in Niedersachsen ist öffentlich nicht frei als Datei zugänglich. Der Fragenkatalog wird durch die Fischereiverbände in kostenpflichtigen Lehrmaterialien bzw. über Lehrgänge und lizenzierte Online-Angebote bereitgestellt.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 360, "pruefungsfragen": 60, "sachgebiete": 6},
    },
    {
        "bundesland": "Rheinland-Pfalz",
        "slug": "rheinland-pfalz",
        "zustaendige_stelle": "Landesfischereiverband Rheinland-Pfalz e.V. (LFV RLP)",
        "quelle": "https://www.lfvrlp.de/",
        "hinweis": "Der offizielle Fragenkatalog für die staatliche Fischerprüfung in Rheinland-Pfalz ist öffentlich nicht frei als Datei zugänglich. Der Fragenkatalog unterliegt dem Urheberrecht/Vertrieb über Lehrgangs- und Verlagsmaterialien (kein kostenloser amtlicher PDF-Download).",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 750, "pruefungsfragen": 50, "sachgebiete": 5},
    },
    {
        "bundesland": "Sachsen-Anhalt",
        "slug": "sachsen-anhalt",
        "zustaendige_stelle": "Ministerium für Wirtschaft, Tourismus, Landwirtschaft und Forsten des Landes Sachsen-Anhalt",
        "quelle": "https://fischerpruefung.sachsen-anhalt.de/",
        "hinweis": "Der offizielle Fragenkatalog für Sachsen-Anhalt ist nicht als öffentlich herunterladbare Datei zugänglich. Das Landesportal fischerpruefung.sachsen-anhalt.de bietet eine geschützte Web-Anwendung; ein frei abrufbarer PDF- oder JSON-Katalog wird behördlich nicht veröffentlicht.",
        "pruefungsdetails": {"pruefungsfragen": 60, "sachgebiete": 5},
    },
    {
        "bundesland": "Thüringen",
        "slug": "thueringen",
        "zustaendige_stelle": "Landesanglerverband Thüringen e.V. (LAVT) / Thüringer Ministerium für Umwelt, Energie und Naturschutz",
        "quelle": "https://www.lavt.de/fischereischein-online-trainer/",
        "hinweis": "Der offizielle Fragenkatalog für die Fischerprüfung in Thüringen ist nicht als öffentlich herunterladbare Katalogdatei zugänglich. Die Bereitstellung erfolgt über den interaktiven Online-Trainer des Landesanglerverbands Thüringen (LAVT) sowie über Lehrgänge.",
        "pruefungsdetails": {"anzahl_katalogfragen_ca": 600, "pruefungsfragen": 60, "sachgebiete": 6},
    },
]


def build_unavailable(info: dict) -> dict:
    return {
        "bundesland": info["bundesland"],
        "slug": info["slug"],
        "schema_version": SCHEMA_VERSION,
        "verfuegbar": False,
        "status": info.get("status", "oeffentlich_nicht_zugaenglich"),
        "loesungen_enthalten": False,
        "katalog_version": None,
        "katalog_datum": None,
        "stand": None,
        "abgerufen_am": FETCHED_AT,
        "naechste_pruefung_empfohlen": NEXT_CHECK,
        "zustaendige_stelle": info["zustaendige_stelle"],
        "quelle": info["quelle"],
        "quellen": {
            "seite": info["quelle"],
            "dateien": info.get("dateien", []),
        },
        "hinweis": info["hinweis"],
        "lizenz_hinweis": UNAVAILABLE_LIZENZ_HINWEIS,
        "pruefungsdetails": info["pruefungsdetails"],
        "anzahl_fragen": 0,
        "kategorien": [],
        "fragen": [],
    }


def enrich_state_data(data: dict) -> dict:
    """Attach Prüfungsordnung, solution status, and optional KI solutions."""
    slug = data["slug"]
    fragen = data.pop("fragen")

    if data.get("verfuegbar"):
        po = PRUEFUNGSORDNUNG.get(slug)
        if not po:
            raise RuntimeError(f"Prüfungsordnung fehlt für verfügbares Bundesland: {slug}")
        total_po = sum(sg["anzahl"] for sg in po["sachgebiete"])
        if total_po != po["anzahl_fragen"]:
            raise RuntimeError(f"{slug}: Prüfungsordnung summe {total_po} != {po['anzahl_fragen']}")
        cat_counts: dict[str, int] = {}
        for q in fragen:
            cat_counts[q["kategorie"]] = cat_counts.get(q["kategorie"], 0) + 1
        for sg in po["sachgebiete"]:
            for cat in sg["kategorien"]:
                if cat not in data["kategorien"]:
                    raise RuntimeError(f"{slug}: Kategorie {cat!r} nicht in katalog kategorien")
            avail = sum(cat_counts.get(cat, 0) for cat in sg["kategorien"])
            if avail < sg["anzahl"]:
                raise RuntimeError(f"{slug}: Sachgebiet {sg['titel']!r} hat nur {avail} < {sg['anzahl']} Fragen")
        data["pruefungsordnung"] = po

    if data.get("loesungen_enthalten"):
        data["ki_loesungen_enthalten"] = False
        data["loesungen_status"] = "amtlich"
    else:
        ki_path = OUT_DIR / slug / "ki_loesungen.json"
        ki_merged = 0
        if data.get("verfuegbar") and ki_path.is_file():
            ki_map = json.loads(ki_path.read_text(encoding="utf-8"))
            for q in fragen:
                key = f"{q['kategorie']}::{q['nummer']}"
                entry = ki_map.get(key)
                if not isinstance(entry, dict):
                    continue
                if entry.get("bildfrage_ohne_abbildung"):
                    q["richtige_antwort"] = None
                    q["richtige_antwort_text"] = None
                    q["erklaerung"] = entry.get("erklaerung", "")
                    q["ki_generiert"] = False
                    q["enthaelt_bild"] = True
                    q["bildfrage_ohne_abbildung"] = True
                    continue
                ans = entry.get("richtige_antwort")
                if ans not in ("a", "b", "c"):
                    continue
                q["richtige_antwort"] = ans
                q["richtige_antwort_text"] = q["antwortmoeglichkeiten"].get(ans)
                q["erklaerung"] = entry.get("erklaerung", "")
                q["antwort_quelle"] = "ki_geschaetzt"
                q["ki_generiert"] = True
                q.pop("bildfrage_ohne_abbildung", None)
                ki_merged += 1
        data["ki_loesungen_enthalten"] = ki_merged > 0
        data["loesungen_status"] = "ki_geschaetzt" if ki_merged > 0 else "nicht_verfuegbar"
        if ki_merged > 0:
            data["ki_hinweis"] = (
                "Für dieses Bundesland wurden keine offiziellen Lösungen veröffentlicht. "
                "Die hinterlegten Antworten und Erklärungen wurden automatisiert per KI analysiert "
                "und als KI-Vorschlag gekennzeichnet."
            )

    data["fragen"] = fragen
    return data


def write_state_json(data: dict) -> Path:
    out_path = OUT_DIR / data["slug"] / "fragen.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return out_path


def main() -> int:
    parsers = [
        parse_hessen,
        parse_bayern,
        parse_brandenburg,
        parse_mecklenburg_vorpommern,
        parse_nrw,
        parse_saarland,
        parse_sachsen,
        parse_schleswig_holstein,
    ]

    summary = []
    for fn in parsers:
        print(f"Verarbeite {fn.__name__} ...", flush=True)
        data = enrich_state_data(fn())
        out_path = write_state_json(data)
        lernen_file = OUT_DIR / data["slug"] / "lernen.json"
        has_lernen = lernen_file.is_file()
        print(
            f"  -> {data['slug']}/fragen.json: {data['anzahl_fragen']} Fragen, "
            f"{len(data['kategorien'])} Kategorien, "
            f"Lösungen={data['loesungen_status']}",
            flush=True,
        )
        summary.append(
            {
                "bundesland": data["bundesland"],
                "slug": data["slug"],
                "datei": f"{data['slug']}/fragen.json",
                "lernen_verfuegbar": has_lernen,
                "lernen_datei": f"{data['slug']}/lernen.json" if has_lernen else None,
                "verfuegbar": True,
                "status": data["status"],
                "loesungen_enthalten": data["loesungen_enthalten"],
                "ki_loesungen_enthalten": data["ki_loesungen_enthalten"],
                "loesungen_status": data["loesungen_status"],
                "katalog_version": data["katalog_version"],
                "katalog_datum": data["katalog_datum"],
                "stand": data.get("stand"),
                "abgerufen_am": data["abgerufen_am"],
                "anzahl_fragen": data["anzahl_fragen"],
                "kategorien": data["kategorien"],
                "pruefungsordnung": data["pruefungsordnung"],
                "quelle": data["quelle"],
                "quellen": data["quellen"],
                "lizenz_hinweis": data["lizenz_hinweis"],
            }
        )

    for info in UNAVAILABLE_STATES:
        data = enrich_state_data(build_unavailable(info))
        out_path = write_state_json(data)
        lernen_file = OUT_DIR / data["slug"] / "lernen.json"
        has_lernen = lernen_file.is_file()
        print(f"  -> {data['slug']}/fragen.json: {data['status']}", flush=True)
        summary.append(
            {
                "bundesland": data["bundesland"],
                "slug": data["slug"],
                "datei": f"{data['slug']}/fragen.json",
                "lernen_verfuegbar": has_lernen,
                "lernen_datei": f"{data['slug']}/lernen.json" if has_lernen else None,
                "verfuegbar": False,
                "status": data["status"],
                "loesungen_enthalten": False,
                "ki_loesungen_enthalten": False,
                "loesungen_status": "nicht_verfuegbar",
                "katalog_version": None,
                "katalog_datum": None,
                "stand": None,
                "abgerufen_am": data["abgerufen_am"],
                "anzahl_fragen": 0,
                "kategorien": [],
                "quelle": data["quelle"],
                "quellen": data["quellen"],
                "hinweis": data["hinweis"],
                "lizenz_hinweis": data["lizenz_hinweis"],
            }
        )

    summary.sort(key=lambda x: x["bundesland"])
    index_data = {
        "titel": "Fischerprüfung Deutschland – Fragenkataloge nach Bundesland",
        "schema_version": SCHEMA_VERSION,
        "erzeugt_am": FETCHED_AT,
        "lizenz_hinweis": AMTLICHES_WERK_HINWEIS,
        "datenschutz_hinweis": (
            "Enthält ausschließlich öffentlich zugängliche amtliche Prüfungsfragen "
            "bzw. Quellenverweise; keine personenbezogenen Daten."
        ),
        "anzahl_bundeslaender": len(summary),
        "anzahl_verfuegbar": sum(1 for s in summary if s["verfuegbar"]),
        "anzahl_mit_loesungen": sum(1 for s in summary if s["loesungen_enthalten"]),
        "anzahl_mit_ki_loesungen": sum(1 for s in summary if s["ki_loesungen_enthalten"]),
        "anzahl_nicht_zugaenglich": sum(1 for s in summary if not s["verfuegbar"]),
        "gesamtanzahl_fragen": sum(s["anzahl_fragen"] for s in summary),
        "bundeslaender": summary,
    }
    (OUT_DIR / "index.json").write_text(
        json.dumps(index_data, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(
        f"\nFertig: {index_data['anzahl_bundeslaender']} Bundesländer "
        f"({index_data['anzahl_verfuegbar']} verfügbar, "
        f"{index_data['anzahl_mit_loesungen']} mit Lösungen, "
        f"{index_data['anzahl_nicht_zugaenglich']} nicht öffentlich zugänglich), "
        f"insgesamt {index_data['gesamtanzahl_fragen']} Fragen."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
