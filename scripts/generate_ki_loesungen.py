#!/usr/bin/env python3
"""Generate AI-estimated answer files (ki_loesungen.json) for states without official keys.

Workflow:
1. Match exact normalized questions against official catalogs (Hessen, Bayern, Brandenburg, Sachsen).
2. Flag image-only questions without embedded images (`bildfrage_ohne_abbildung = True`).
3. Export remaining batches (`--prepare`) for parallel LLM evaluation via `run_workflow`,
   then merge & validate results (`--assemble`) into `web/data/{slug}/ki_loesungen.json`.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "web" / "data"

OFFICIAL_STATES = ["hessen", "bayern", "brandenburg", "sachsen"]
TARGET_STATES = [
    "mecklenburg-vorpommern",
    "nordrhein-westfalen",
    "saarland",
    "schleswig-holstein",
]

IMAGE_HINT = (
    "Hinweis: Bildfrage ohne eingebettete Abbildung im offenen Textkatalog – "
    "Antwortoptionen ohne Bildvorlage nicht eindeutig bestimmbar; "
    "KI-Schätzung dient nur als Platzhalter."
)

IMAGE_PATTERN = re.compile(
    r"(welche\s+(fisch|krebs|muschel)art\s+ist\s+(in\s+der\s+abbildung\s+dargestellt|abgebildet)"
    r"|welcher\s+knoten\s+ist\s+unten\s+abgebildet"
    r"|bild\s+sfk_)",
    re.IGNORECASE,
)

STATE_LAW_NOTES = {
    "mecklenburg-vorpommern": (
        "Landesrecht Mecklenburg-Vorpommern (LFischG M-V, BiFVO M-V, KüFVO M-V):\n"
        "- Binnengewässer Mindestmaße/Schonzeiten: Hecht 45 cm (01.03.–30.04.), Zander 45 cm, "
        "Karpfen 40 cm, Aal 50 cm (01.12.–28.02. mit Handangel), Bachforelle 30 cm (01.10.–31.03.), "
        "Äsche 30 cm, Barbe ganzjährig geschützt.\n"
        "- Küstengewässer: Hecht 50 cm, Zander 45 cm (23.04.–22.05.), Bach-/Meerforelle 45 cm."
    ),
    "nordrhein-westfalen": (
        "Landesrecht Nordrhein-Westfalen (LFischG NRW, LFischO NRW):\n"
        "- Mindestmaße/Schonzeiten: Hecht 45 cm (15.02.–30.04.), Zander 40 cm (01.04.–31.05.), "
        "Karpfen 35 cm, Aal 50 cm (01.10.–01.03. nur Rheinhauptstrom), Bachforelle 25 cm (20.10.–15.03.), "
        "Barbe 35 cm (15.05.–15.06.), Äsche 30 cm (01.03.–30.04.)."
    ),
    "saarland": (
        "Landesrecht Saarland (SFischG, LFO Saarland):\n"
        "- Mindestmaße/Schonzeiten: Hecht 50 cm (15.02.–31.05.), Zander 45 cm (15.02.–31.05.), "
        "Aal 50 cm (keine Schonzeit), Bachforelle 25 cm (01.10.–31.03.), Barbe 40 cm (15.03.–15.06.), "
        "Meerforelle & Lachs ganzjährig geschützt."
    ),
    "schleswig-holstein": (
        "Landesrecht Schleswig-Holstein (LFischG SH, BiFO SH, KüFO SH):\n"
        "- Binnengewässer Mindestmaße/Schonzeiten: Hecht 45 cm (15.02.–15.04.), Zander 45 cm (15.03.–15.05.), "
        "Aal 50 cm, Bachforelle 30 cm (01.10.–28.02.), Meerforelle 40 cm (01.10.–28.02.), "
        "Lachs 60 cm (01.10.–28.02.), Barbe ganzjährig geschützt."
    ),
}


def normalize_text(text: str | None) -> str:
    if not text:
        return ""
    s = text.lower().strip()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"[\.\,\;\:\?\!\-\–\—\(\)\"\'\„\“\‚\‘\/]", "", s)
    return re.sub(r"\s+", " ", s).strip()


def make_key(q: dict[str, Any]) -> str:
    return f"{q['kategorie']}::{q['nummer']}"


def build_official_index() -> dict[tuple[str, tuple[str, ...]], tuple[str, str]]:
    """Map normalized (question, sorted options) -> (correct_option_text, erklaerung)."""
    raw: dict[tuple[str, tuple[str, ...]], list[tuple[str, str]]] = {}
    for state in OFFICIAL_STATES:
        path = DATA_DIR / state / "fragen.json"
        data = json.loads(path.read_text(encoding="utf-8"))
        for q in data["fragen"]:
            opts = q.get("antwortmoeglichkeiten", {})
            ans_key = q.get("richtige_antwort")
            if ans_key not in ("a", "b", "c"):
                continue
            ans_text = opts.get(ans_key, "")
            erk = (q.get("erklaerung") or "").strip()
            sig = (normalize_text(q["frage"]), tuple(sorted(normalize_text(v) for v in opts.values())))
            raw.setdefault(sig, []).append((ans_text, erk))

    resolved: dict[tuple[str, tuple[str, ...]], tuple[str, str]] = {}
    for sig, entries in raw.items():
        if len({normalize_text(e[0]) for e in entries}) == 1:
            best_erk = next((e[1] for e in entries if e[1]), "")
            resolved[sig] = (entries[0][0], best_erk)
    return resolved


def is_image_question_without_asset(q: dict[str, Any]) -> bool:
    return bool(IMAGE_PATTERN.search(q.get("frage", "")))


def prepare_batches(batch_size: int = 38) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Build deterministic answers (official matches & image placeholders) and LLM batches."""
    official_index = build_official_index()
    prebuilt: dict[str, dict[str, Any]] = {s: {} for s in TARGET_STATES}
    batches: list[dict[str, Any]] = []

    for state in TARGET_STATES:
        data = json.loads((DATA_DIR / state / "fragen.json").read_text(encoding="utf-8"))
        need_erk_only: list[dict[str, Any]] = []
        by_cat: dict[str, list[dict[str, Any]]] = {}

        for q in data["fragen"]:
            qkey = make_key(q)
            opts = q["antwortmoeglichkeiten"]
            if is_image_question_without_asset(q):
                prebuilt[state][qkey] = {
                    "richtige_antwort": "a",
                    "richtige_antwort_text": opts["a"],
                    "erklaerung": IMAGE_HINT,
                    "bildfrage_ohne_abbildung": True,
                }
                continue

            sig = (normalize_text(q["frage"]), tuple(sorted(normalize_text(v) for v in opts.values())))
            if sig in official_index:
                ans_text_ref, erk = official_index[sig]
                norm_ref = normalize_text(ans_text_ref)
                matched_letter = next((k for k, v in opts.items() if normalize_text(v) == norm_ref), None)
                if matched_letter in ("a", "b", "c"):
                    if erk:
                        prebuilt[state][qkey] = {
                            "richtige_antwort": matched_letter,
                            "richtige_antwort_text": opts[matched_letter],
                            "erklaerung": erk,
                            "bildfrage_ohne_abbildung": False,
                        }
                    else:
                        need_erk_only.append({
                            "state": state,
                            "key": qkey,
                            "kategorie": q["kategorie"],
                            "nummer": q["nummer"],
                            "frage": q["frage"],
                            "a": opts["a"],
                            "b": opts["b"],
                            "c": opts["c"],
                            "verified_antwort": matched_letter,
                        })
                    continue

            by_cat.setdefault(q["kategorie"], []).append({
                "state": state,
                "key": qkey,
                "kategorie": q["kategorie"],
                "nummer": q["nummer"],
                "frage": q["frage"],
                "a": opts["a"],
                "b": opts["b"],
                "c": opts["c"],
            })

        if need_erk_only:
            for i in range(0, len(need_erk_only), batch_size):
                batches.append({
                    "state": state,
                    "kategorie": "Abgeglichene Fragen (Erklärung ergänzen)",
                    "mode": "erklaerung_only",
                    "items": need_erk_only[i : i + batch_size],
                })

        for cat, items in by_cat.items():
            for i in range(0, len(items), batch_size):
                batches.append({
                    "state": state,
                    "kategorie": cat,
                    "mode": "solve",
                    "items": items[i : i + batch_size],
                })

    return prebuilt, batches


def validate_state_output(state: str, result: dict[str, Any]) -> None:
    fragen = json.loads((DATA_DIR / state / "fragen.json").read_text(encoding="utf-8"))["fragen"]
    assert len(result) == len(fragen), f"{state}: count mismatch {len(result)} != {len(fragen)}"
    for q in fragen:
        qkey = make_key(q)
        assert qkey in result, f"{state}: missing {qkey}"
        entry = result[qkey]
        ans = entry.get("richtige_antwort")
        assert ans in ("a", "b", "c"), f"{state} {qkey}: invalid answer {ans!r}"
        expected_text = q["antwortmoeglichkeiten"][ans]
        assert entry.get("richtige_antwort_text") == expected_text, f"{state} {qkey}: text mismatch"
        assert isinstance(entry.get("erklaerung"), str) and entry["erklaerung"].strip(), f"{state} {qkey}: empty erklaerung"
        assert isinstance(entry.get("bildfrage_ohne_abbildung"), bool), f"{state} {qkey}: missing bool bildfrage_ohne_abbildung"


def assemble_outputs(prebuilt: dict[str, dict[str, Any]], llm_results_path: Path) -> None:
    raw = json.loads(llm_results_path.read_text(encoding="utf-8"))
    by_state_llm: dict[str, dict[str, dict[str, Any]]] = {s: {} for s in TARGET_STATES}
    for entry in raw:
        by_state_llm[entry["state"]][entry["key"]] = entry

    for state in TARGET_STATES:
        fragen = json.loads((DATA_DIR / state / "fragen.json").read_text(encoding="utf-8"))["fragen"]
        out: dict[str, dict[str, Any]] = {}
        for q in fragen:
            qkey = make_key(q)
            if qkey in prebuilt[state]:
                out[qkey] = prebuilt[state][qkey]
            else:
                llm = by_state_llm[state].get(qkey)
                if not llm:
                    raise KeyError(f"Missing LLM result for {state} {qkey}")
                ans = llm["richtige_antwort"].strip().lower()
                if ans not in ("a", "b", "c"):
                    raise ValueError(f"Invalid answer {ans!r} for {state} {qkey}")
                out[qkey] = {
                    "richtige_antwort": ans,
                    "richtige_antwort_text": q["antwortmoeglichkeiten"][ans],
                    "erklaerung": llm["erklaerung"].strip(),
                    "bildfrage_ohne_abbildung": False,
                }

        validate_state_output(state, out)
        out_path = DATA_DIR / state / "ki_loesungen.json"
        out_path.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"Wrote & validated {out_path} ({len(out)} entries)")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--prepare", type=Path, help="Write prepared batches JSON for run_workflow")
    parser.add_argument("--assemble", type=Path, help="Merge LLM batch results JSON into web/data/{slug}/ki_loesungen.json")
    parser.add_argument("--validate-only", action="store_true", help="Validate existing web/data/{slug}/ki_loesungen.json files")
    parser.add_argument("--batch-size", type=int, default=38)
    args = parser.parse_args()

    if args.validate_only:
        for state in TARGET_STATES:
            data = json.loads((DATA_DIR / state / "ki_loesungen.json").read_text(encoding="utf-8"))
            validate_state_output(state, data)
            print(f"Validated {state}: {len(data)} entries")
        return

    prebuilt, batches = prepare_batches(batch_size=args.batch_size)
    if args.prepare:
        payload = {"law_notes": STATE_LAW_NOTES, "batches": batches}
        args.prepare.parent.mkdir(parents=True, exist_ok=True)
        args.prepare.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        total_items = sum(len(b["items"]) for b in batches)
        print(f"Prepared {len(batches)} batches ({total_items} items) -> {args.prepare}")
        for state in TARGET_STATES:
            print(f"  {state}: prebuilt={len(prebuilt[state])}")
        return

    if args.assemble:
        assemble_outputs(prebuilt, args.assemble)
        return

    parser.print_help()


if __name__ == "__main__":
    main()
