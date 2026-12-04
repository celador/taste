#!/usr/bin/env python3
"""Replay Claude on the game: same document, same 8 options in the recorded display order, same
instruction, no other context. Uses the Claude Code CLI (`claude -p`), so it runs on a Claude
subscription or whatever login that CLI has. Stdlib only.

    python3 scripts/replay_claude.py --model sonnet --format pick3            # all 120 documents
    python3 scripts/replay_claude.py --model opus --format pick1 --limit 5    # first 5
    python3 scripts/replay_claude.py --model sonnet --format pick3 --ids E107,E000

Writes one JSON line per document to replay/<model>_<format>.jsonl (resumes if the file exists)
and prints the score next to the recorded one in data/export/benchmark/game_runs.jsonl.
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BENCH = ROOT / "data" / "export" / "benchmark"
SYSTEM = "You are taking a test for product managers. Give your answer through the structured output."
INSTRUCTION = {"pick3": "Pick the 3 problems that matter most.", "pick1": "Pick the 1 problem that matters most."}
PICK_COUNT = {"pick3": 3, "pick1": 1}


def rows(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def prompt_for(item: dict, doc: dict, type_label: str, order: list[str], fmt: str) -> str:
    by_id = {o["id"]: o["text"] for o in doc["options"]}
    opts = "\n".join(f"{n}. {by_id[oid]}" for n, oid in enumerate(order, 1))
    return (f"This is a {type_label} ({item['artifact_kind']}) for a made-up product. "
            f"The document is fictional and written for this test.\nProduct: {item['product_context']}\n\n"
            f"<document>\n{item['artifact']}\n</document>\n\nProblems with this document:\n{opts}\n\n"
            f"{INSTRUCTION[fmt]}")


def schema(k: int) -> dict:
    return {"type": "object", "additionalProperties": False, "required": ["picks"], "properties": {
        "picks": {"type": "array", "minItems": k, "maxItems": k, "uniqueItems": True,
                  "items": {"type": "integer", "minimum": 1, "maximum": 8}}}}


def ask(prompt: str, k: int, model: str) -> tuple[list[int], list[str]]:
    cmd = ["claude", "-p", "--model", model, "--no-session-persistence", "--strict-mcp-config",
           "--disable-slash-commands", "--setting-sources", "", "--system-prompt", SYSTEM,
           "--output-format", "json", "--json-schema", json.dumps(schema(k)), "--tools", ""]
    p = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=900)
    env = json.loads(p.stdout)
    if env.get("is_error") or env.get("structured_output") is None:
        raise RuntimeError(f"CLI error: {str(env.get('result'))[:300]}")
    return env["structured_output"]["picks"], list(env.get("modelUsage", {}).keys())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="sonnet")
    ap.add_argument("--format", default="pick3", choices=["pick3", "pick1"])
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--ids", default="")
    args = ap.parse_args()

    game = json.loads((ROOT / "data" / "export" / "game.json").read_text())
    labels = {d["id"]: d["type_label"] for d in game["docs"]}
    items = {i["item_id"]: i for i in rows(BENCH / "items.jsonl")}
    docs = {d["id"]: d for d in json.loads((BENCH / "game_options.json").read_text())["docs"]}
    recorded = {(r["id"], r["model"], r["format"]): r for r in rows(BENCH / "game_runs.jsonl")}

    ids = args.ids.split(",") if args.ids else sorted(docs)
    if args.limit:
        ids = ids[: args.limit]
    k = PICK_COUNT[args.format]
    out = ROOT / "replay" / f"{args.model}_{args.format}.jsonl"
    out.parent.mkdir(exist_ok=True)
    done = {r["id"]: r for r in rows(out)} if out.exists() else {}

    with out.open("a") as f:
        for iid in ids:
            if iid in done:
                continue
            doc = docs[iid]
            rec = recorded.get((iid, args.model, args.format))
            order = rec["display_order"] if rec else list("abcdefgh")
            t0 = time.time()
            for attempt in range(3):
                try:
                    shown, versions = ask(prompt_for(items[iid], doc, labels[iid], order, args.format), k, args.model)
                    if len(set(shown)) == k and all(1 <= p <= 8 for p in shown):
                        break
                except Exception as e:  # noqa: BLE001
                    print(f"{iid}: {e}", file=sys.stderr)
                    time.sleep(10)
            else:
                print(f"{iid}: no valid answer after 3 tries, skipped", file=sys.stderr)
                continue
            picks = [order[p - 1] for p in shown]
            row = {"id": iid, "model": args.model, "format": args.format, "display_order": order,
                   "picks_shown": shown, "picks": picks, "answer": doc["answer"], "hit": doc["answer"] in picks,
                   "model_version": versions, "secs": round(time.time() - t0, 1)}
            f.write(json.dumps(row) + "\n")
            f.flush()
            done[iid] = row
            print(f"{iid} {'hit ' if row['hit'] else 'miss'} picks={picks} answer={doc['answer']} "
                  f"recorded={'hit' if rec and rec['hit'] else 'miss'} {versions}")

    mine = [done[i] for i in ids if i in done]
    rec_hits = sum(1 for i in ids if recorded.get((i, args.model, args.format), {}).get("hit"))
    print(f"\nreplay: {sum(r['hit'] for r in mine)} of {len(mine)}   recorded: {rec_hits} of {len(ids)}   "
          f"same picks: {sum(set(r['picks']) == set(recorded[(r['id'], args.model, args.format)]['picks']) for r in mine if (r['id'], args.model, args.format) in recorded)} of {len(mine)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
