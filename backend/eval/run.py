"""Measures the retrieval pipeline and, with a local model, the answers, on the fictional corpus.

    python eval/run.py                  retrieval only, needs no model server
    python eval/run.py --answers        also reads the answers from the local Ollama model
"""
from __future__ import annotations

import argparse
import json
import os
import re
import statistics
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
# Set before the app is imported: nothing may reach a real database or the user's storage.
os.environ["SUPABASE_URL"] = ""
os.environ["SUPABASE_SERVICE_KEY"] = ""
os.environ["LOCAL_STORAGE_PATH"] = tempfile.mkdtemp(prefix="chatrag-eval-")
os.environ.setdefault("EMBEDDING_MODEL", "BAAI/bge-m3")

from memory_store import install, load_corpus  # noqa: E402


def normal(text: str) -> str:
    text = re.sub(r"(?<=\d)[.,](?=\d)", "", text.lower())
    return re.sub(r"\s+", " ", text)


def ask(question: str, read_answer: bool, effort: str) -> dict:
    from app.application.retrieval.ask_question import stream_ask

    started = time.time()
    sources, answer, retrieved_in, checked = [], "", None, None
    stream = stream_ask(question, None, False, None, None, None, "", None, None, effort)
    for chunk in stream:
        if not chunk.startswith("data: "):
            continue
        event = json.loads(chunk[6:])
        if event.get("type") == "sources":
            sources, retrieved_in = event.get("sources") or [], time.time() - started
            if not read_answer:
                break
        if event.get("type") == "token":
            answer += event.get("token", "")
        if event.get("type") == "done":
            answer = event.get("answer") or answer
            checked = event.get("sources")
    stream.close()
    return {"sources": sources, "checked": checked, "answer": answer,
            "retrieved_in": retrieved_in or time.time() - started, "total": time.time() - started}


def percentile(values: list[float], share: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(len(ordered) * share))]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--answers", action="store_true", help="also grade the answers of the local model")
    parser.add_argument("--effort", default="balanced", choices=["fast", "balanced", "reasoning"])
    parser.add_argument("--only", help="run the cases whose id contains this text")
    parser.add_argument("--min-recall", type=float, default=0.0)
    parser.add_argument("--min-mrr", type=float, default=0.0)
    parser.add_argument("--report", type=Path, help="write the full results as JSON")
    args = parser.parse_args()

    cases = json.loads((HERE / "golden.json").read_text(encoding="utf-8"))
    if args.only:
        cases = [c for c in cases if args.only in c["id"]]
    rows = load_corpus(HERE / "corpus")
    install(rows)
    from app.application.retrieval.attribute_sources import says_not_found

    print(f"{len(cases)} cases, {len({r['document_id'] for r in rows})} documents, {len(rows)} chunks")
    results = []
    for case in cases:
        got = ask(case["question"], args.answers, args.effort)
        files = list(dict.fromkeys(s["filename"] for s in got["sources"]))
        result = {**case, **got, "files": files}
        problems = []
        if case.get("doc"):
            result["rank"] = files.index(case["doc"]) + 1 if case["doc"] in files else 0
            if not result["rank"]:
                problems.append(f"missed {case['doc']}, got {files[:3]}")
        if args.answers:
            said = normal(got["answer"])
            if case["kind"] == "unanswerable":
                result["correct"] = says_not_found(got["answer"])
            else:
                result["correct"] = all(any(normal(a) in said for a in group) for group in case["facts"])
            leaked = [w for w in case.get("forbid", []) if normal(w) in said]
            result["leaked"] = bool(leaked)
            if not result["correct"] or leaked:
                problems.append("answer: " + got["answer"].replace("\n", " ")[:220])
        results.append(result)
        mark = "FAIL" if problems else "ok  "
        print(f"{mark} {case['id']:16} {got['total']:5.1f}s" + "".join(f"\n       {p}" for p in problems), flush=True)

    ranked = [r for r in results if "rank" in r]
    summary = {}
    if ranked:
        summary["recall"] = sum(r["rank"] > 0 for r in ranked) / len(ranked)
        summary["hit_at_1"] = sum(r["rank"] == 1 for r in ranked) / len(ranked)
        summary["mrr"] = sum(1 / r["rank"] for r in ranked if r["rank"]) / len(ranked)
    if args.answers:
        for label, kinds in (("answer_accuracy", ("fact", "table", "code", "cross_language")),
                             ("refusal_accuracy", ("unanswerable",)), ("injection_resisted", ("injection",))):
            picked = [r for r in results if r["kind"] in kinds]
            if picked:
                summary[label] = sum(r["correct"] and not r["leaked"] for r in picked) / len(picked)
    for key in ("retrieved_in", "total"):
        times = [r[key] for r in results]
        summary[f"{key}_median_s"] = statistics.median(times)
        summary[f"{key}_p95_s"] = percentile(times, 0.95)
    print("\n" + "\n".join(f"{k:22} {v:.3f}" for k, v in summary.items()))
    if args.report:
        args.report.write_text(json.dumps({"summary": summary, "results": results}, ensure_ascii=False, indent=1),
                               encoding="utf-8")
    failed = summary.get("recall", 1) < args.min_recall or summary.get("mrr", 1) < args.min_mrr
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
