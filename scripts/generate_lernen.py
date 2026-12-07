#!/usr/bin/env python3
"""Generate and validate Kompaktwissen (lernen.json) for Bundeslaender."""

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PHASE1_STATES = ["bayern", "brandenburg", "sachsen"]
PHASE2_STATES = [
    "mecklenburg-vorpommern",
    "nordrhein-westfalen",
    "saarland",
    "schleswig-holstein",
]
ALL_TARGET_STATES = PHASE1_STATES + PHASE2_STATES

DEFAULT_DATA_DIR = Path(__file__).resolve().parent.parent / "web" / "data"


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def load_state_questions(
    slug: str, data_dir: Path
) -> Tuple[List[str], Dict[str, List[Dict[str, Any]]]]:
    """Load ordered categories and enriched question dicts for a Bundesland."""
    fragen_path = data_dir / slug / "fragen.json"
    fragen_data = load_json(fragen_path)
    questions = fragen_data["fragen"] if isinstance(fragen_data, dict) else fragen_data

    ki_path = data_dir / slug / "ki_loesungen.json"
    ki_map: Dict[str, Dict[str, Any]] = {}
    if ki_path.is_file():
        ki_raw = load_json(ki_path)
        if isinstance(ki_raw, dict):
            ki_map = ki_raw

    cat_order: List[str] = []
    if isinstance(fragen_data, dict) and isinstance(fragen_data.get("kategorien"), list):
        for k in fragen_data["kategorien"]:
            if isinstance(k, str) and k not in cat_order:
                cat_order.append(k)

    by_cat: Dict[str, List[Dict[str, Any]]] = {}
    for q in questions:
        kat = q["kategorie"]
        if kat not in by_cat:
            by_cat[kat] = []
            if kat not in cat_order:
                cat_order.append(kat)

        key = f"{kat}::{q['nummer']}"
        ki_entry = ki_map.get(key, {})

        ans_text = q.get("richtige_antwort_text") or ""
        if not ans_text:
            ans_key = q.get("richtige_antwort") or ki_entry.get("richtige_antwort")
            opts = q.get("antwortmoeglichkeiten") or {}
            ans_text = ki_entry.get("richtige_antwort_text") or opts.get(ans_key, "")

        bild_ohne_abb = bool(
            q.get("bildfrage_ohne_abbildung") or ki_entry.get("bildfrage_ohne_abbildung")
        )
        erklaerung = q.get("erklaerung") or ki_entry.get("erklaerung") or ""

        item: Dict[str, Any] = {
            "nummer": q["nummer"],
            "frage": q["frage"],
            "antwort": ans_text,
        }
        if bild_ohne_abb:
            item["bildfrage_ohne_abbildung"] = True
        if erklaerung and not bild_ohne_abb:
            item["erklaerung"] = erklaerung
        by_cat[kat].append(item)

    # Keep only categories that actually have questions, in exact order.
    ordered_cats = [k for k in cat_order if by_cat.get(k)]
    return ordered_cats, by_cat


def suggest_topic_range(n_questions: int, n_chunks: int) -> Tuple[int, int]:
    """Return target (min_topics, max_topics) for a chunk."""
    if n_questions <= 10:
        return (1, 3)
    if n_questions <= 35:
        return (3, 5)
    if n_chunks == 1:
        return (4, 8)
    if n_chunks == 2:
        return (3, 5)
    return (2, 4)


def prepare_work_items(
    slugs: List[str], data_dir: Path, work_dir: Path, max_chunk_size: int = 95
) -> Dict[str, Any]:
    """Split each category into synthesis chunks and write input JSON files."""
    inputs_dir = work_dir / "inputs"
    outputs_dir = work_dir / "outputs"
    inputs_dir.mkdir(parents=True, exist_ok=True)
    outputs_dir.mkdir(parents=True, exist_ok=True)

    manifest_items: List[Dict[str, Any]] = []

    for slug in slugs:
        ordered_cats, by_cat = load_state_questions(slug, data_dir)
        for cat_idx, kat in enumerate(ordered_cats):
            qs = by_cat[kat]
            n_chunks = max(1, math.ceil(len(qs) / max_chunk_size))
            chunk_size = math.ceil(len(qs) / n_chunks)

            for chunk_idx in range(n_chunks):
                start = chunk_idx * chunk_size
                end = min(len(qs), (chunk_idx + 1) * chunk_size)
                chunk_qs = qs[start:end]
                if not chunk_qs:
                    continue

                item_id = f"{slug}__c{cat_idx:02d}__p{chunk_idx:02d}"
                input_path = inputs_dir / f"{item_id}.json"
                output_path = outputs_dir / f"{item_id}.json"

                min_t, max_t = suggest_topic_range(len(chunk_qs), n_chunks)
                payload = {
                    "slug": slug,
                    "cat_idx": cat_idx,
                    "kategorie": kat,
                    "chunk_idx": chunk_idx,
                    "n_chunks": n_chunks,
                    "target_topics": [min_t, max_t],
                    "expected_nummers": [str(q["nummer"]) for q in chunk_qs],
                    "questions": chunk_qs,
                }
                save_json(input_path, payload)

                manifest_items.append(
                    {
                        "id": item_id,
                        "slug": slug,
                        "cat_idx": cat_idx,
                        "kategorie": kat,
                        "chunk_idx": chunk_idx,
                        "n_chunks": n_chunks,
                        "question_count": len(chunk_qs),
                        "input_path": str(input_path),
                        "output_path": str(output_path),
                    }
                )

    manifest = {"slugs": slugs, "items": manifest_items}
    save_json(work_dir / "manifest.json", manifest)
    return manifest


def normalize_nummer(raw_val: Any, str_to_exact: Dict[str, Any]) -> Optional[Any]:
    """Map an LLM-returned question number back to the exact value in fragen.json."""
    if raw_val is None:
        return None
    s = str(raw_val).strip()
    if s in str_to_exact:
        return str_to_exact[s]
    # Handle e.g. "01" -> "1" for int-keyed states
    if s.isdigit():
        s_int = str(int(s))
        if s_int in str_to_exact:
            return str_to_exact[s_int]
    return None


def assemble_state(slug: str, data_dir: Path, work_dir: Path) -> Path:
    """Assemble chunk outputs into web/data/{slug}/lernen.json and validate."""
    ordered_cats, by_cat = load_state_questions(slug, data_dir)
    outputs_dir = work_dir / "outputs"

    categories_out: List[Dict[str, Any]] = []

    for cat_idx, kat in enumerate(ordered_cats):
        qs = by_cat[kat]
        str_to_exact = {str(q["nummer"]): q["nummer"] for q in qs}
        chunk_files = sorted(outputs_dir.glob(f"{slug}__c{cat_idx:02d}__p*.json"))
        if not chunk_files:
            raise FileNotFoundError(
                f"No chunk outputs found for {slug} category #{cat_idx}: {kat}"
            )

        short_title = ""
        intro = ""
        topics_out: List[Dict[str, Any]] = []

        for cf in chunk_files:
            chunk_data = load_json(cf)
            if not short_title and chunk_data.get("shortTitle"):
                short_title = str(chunk_data["shortTitle"]).strip()
            if not intro and chunk_data.get("intro"):
                intro = str(chunk_data["intro"]).strip()

            for topic in chunk_data.get("topics", []):
                title = str(topic.get("title", "")).strip()
                facts_out: List[Dict[str, Any]] = []
                for fact in topic.get("facts", []):
                    label = str(fact.get("label", "")).strip()
                    text = str(fact.get("text", "")).strip()
                    raw_qs = fact.get("q", [])
                    norm_qs: List[Any] = []
                    seen_q: set = set()
                    for rq in raw_qs:
                        exact = normalize_nummer(rq, str_to_exact)
                        if exact is not None:
                            key = (type(exact).__name__, exact)
                            if key not in seen_q:
                                seen_q.add(key)
                                norm_qs.append(exact)
                    if label and text and norm_qs:
                        facts_out.append({"label": label, "text": text, "q": norm_qs})

                if title and facts_out:
                    topic_num = len(topics_out) + 1
                    topics_out.append(
                        {
                            "id": f"k{cat_idx + 1}-t{topic_num}",
                            "title": title,
                            "facts": facts_out,
                        }
                    )

        categories_out.append(
            {
                "id": f"k{cat_idx + 1}",
                "kategorie": kat,
                "shortTitle": short_title or kat,
                "intro": intro or f"Wichtiges Prüfungswissen zum Sachgebiet {kat}.",
                "topics": topics_out,
            }
        )

    out_path = data_dir / slug / "lernen.json"
    save_json(out_path, categories_out)
    ok, errors = validate_lernen(slug, data_dir)
    if not ok:
        raise ValueError(
            f"Validation failed for {slug} after assembly:\n" + "\n".join(errors)
        )
    return out_path


def validate_lernen(slug: str, data_dir: Path) -> Tuple[bool, List[str]]:
    """Validate web/data/{slug}/lernen.json against web/data/{slug}/fragen.json."""
    lernen_path = data_dir / slug / "lernen.json"
    if not lernen_path.is_file():
        return False, [f"{slug}: missing {lernen_path}"]

    errors: List[str] = []
    ordered_cats, by_cat = load_state_questions(slug, data_dir)
    lernen_data = load_json(lernen_path)

    if not isinstance(lernen_data, list):
        return False, [f"{slug}: top-level lernen.json must be a JSON array"]

    actual_cats = [c.get("kategorie") for c in lernen_data if isinstance(c, dict)]
    if actual_cats != ordered_cats:
        errors.append(
            f"{slug}: category list/order mismatch.\n  expected: {ordered_cats}\n  actual:   {actual_cats}"
        )

    seen_cat_ids: set = set()
    seen_topic_ids: set = set()
    total_topics = 0
    total_facts = 0

    for idx, cat in enumerate(lernen_data):
        if not isinstance(cat, dict):
            errors.append(f"{slug}: category #{idx} is not an object")
            continue

        cid = cat.get("id")
        kat = cat.get("kategorie")
        if not isinstance(cid, str) or not cid.strip():
            errors.append(f"{slug}: category #{idx} missing id")
        elif cid in seen_cat_ids:
            errors.append(f"{slug}: duplicate category id {cid!r}")
        else:
            seen_cat_ids.add(cid)

        for field in ("shortTitle", "intro"):
            val = cat.get(field)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"{slug} [{cid}]: empty {field}")

        topics = cat.get("topics")
        if not isinstance(topics, list) or not topics:
            errors.append(f"{slug} [{cid}]: topics must be a non-empty list")
            continue

        expected_qs = by_cat.get(kat, [])
        expected_typed = {(type(q["nummer"]), q["nummer"]) for q in expected_qs}
        covered_typed: set = set()

        for tidx, topic in enumerate(topics):
            total_topics += 1
            if not isinstance(topic, dict):
                errors.append(f"{slug} [{cid}]: topic #{tidx} is not an object")
                continue

            tid = topic.get("id")
            if not isinstance(tid, str) or not tid.strip():
                errors.append(f"{slug} [{cid}]: topic #{tidx} missing id")
            elif tid in seen_topic_ids:
                errors.append(f"{slug} [{cid}]: duplicate topic id {tid!r}")
            else:
                seen_topic_ids.add(tid)

            if not isinstance(topic.get("title"), str) or not topic["title"].strip():
                errors.append(f"{slug} [{tid}]: empty topic title")

            facts = topic.get("facts")
            if not isinstance(facts, list) or not facts:
                errors.append(f"{slug} [{tid}]: facts must be a non-empty list")
                continue

            for fidx, fact in enumerate(facts):
                total_facts += 1
                if not isinstance(fact, dict):
                    errors.append(f"{slug} [{tid}]: fact #{fidx} is not an object")
                    continue
                for field in ("label", "text"):
                    if not isinstance(fact.get(field), str) or not fact[field].strip():
                        errors.append(f"{slug} [{tid}] fact #{fidx}: empty {field}")
                q_list = fact.get("q")
                if not isinstance(q_list, list) or not q_list:
                    errors.append(f"{slug} [{tid}] fact #{fidx}: q must be non-empty")
                    continue

                for q_num in q_list:
                    key = (type(q_num), q_num)
                    if key not in expected_typed:
                        errors.append(
                            f"{slug} [{tid}] fact #{fidx}: invalid/type-mismatch nummer {q_num!r} ({type(q_num).__name__}) in {kat!r}"
                        )
                    else:
                        covered_typed.add(key)

        missing = expected_typed - covered_typed
        if missing:
            sample = sorted([repr(x[1]) for x in missing])[:15]
            errors.append(
                f"{slug} [{cid} / {kat}]: missing {len(missing)}/{len(expected_typed)} questions (e.g. {', '.join(sample)})"
            )

    if not errors:
        total_qs = sum(len(v) for v in by_cat.values())
        print(
            f"[OK] {slug}: {len(lernen_data)} categories, {total_topics} topics, {total_facts} facts, {total_qs}/{total_qs} unique (kategorie, nummer) covered (100%)"
        )
    return len(errors) == 0, errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate and validate lernen.json")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_prep = sub.add_parser("prepare", help="Prepare category chunks for synthesis")
    p_prep.add_argument("slugs", nargs="+", help="State slugs to prepare")
    p_prep.add_argument("--work-dir", required=True, type=Path)
    p_prep.add_argument("--data-dir", default=DEFAULT_DATA_DIR, type=Path)
    p_prep.add_argument("--max-chunk-size", default=95, type=int)

    p_asm = sub.add_parser("assemble", help="Assemble synthesized chunks into lernen.json")
    p_asm.add_argument("slugs", nargs="+", help="State slugs to assemble")
    p_asm.add_argument("--work-dir", required=True, type=Path)
    p_asm.add_argument("--data-dir", default=DEFAULT_DATA_DIR, type=Path)

    p_val = sub.add_parser("validate", help="Validate lernen.json files")
    p_val.add_argument("slugs", nargs="*", default=ALL_TARGET_STATES)
    p_val.add_argument("--data-dir", default=DEFAULT_DATA_DIR, type=Path)

    args = parser.parse_args()

    if args.cmd == "prepare":
        manifest = prepare_work_items(
            args.slugs, args.data_dir, args.work_dir, args.max_chunk_size
        )
        print(
            f"Prepared {len(manifest['items'])} chunks for {len(args.slugs)} states in {args.work_dir}"
        )
        return 0

    if args.cmd == "assemble":
        for slug in args.slugs:
            out_path = assemble_state(slug, args.data_dir, args.work_dir)
            print(f"Wrote {out_path}")
        return 0

    if args.cmd == "validate":
        all_ok = True
        for slug in args.slugs:
            ok, errs = validate_lernen(slug, args.data_dir)
            if not ok:
                all_ok = False
                for e in errs:
                    print(f"[FAIL] {e}", file=sys.stderr)
        return 0 if all_ok else 1

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
