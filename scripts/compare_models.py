"""
compare_models.py - re-scores books you already have with another model and compares
the new scores with the ones in data/books.json. Nothing in books.json is changed.

Run from the project folder:
  python scripts/compare_models.py --model claude-haiku-5-5
  python scripts/compare_models.py --model claude-sonnet-5-5     # baseline, for comparison

Both runs use the same 30 books (picked at random once, but always the same 30).
Run both: the Sonnet run shows how much any fresh run differs from your existing scores,
so you can see whether Haiku differs clearly more than that.

Prints:
  - average difference per metric (0-100 scale), and overall
  - how often the main genre and the genre tags agree
  - the books that differ most
Results are also saved to data/model_test/<model>.json.
"""

import argparse
import json
import random
import statistics

from claude_api import Claude, run_jobs
from common import DATA, book_slug, load_catalog, load_json
from score_books import score_one
from validate import CONDITIONAL_METRICS, CORE_METRICS

SAMPLE = 30
SEED = 7  # same seed = same 30 books every run


def main():
    parser = argparse.ArgumentParser(description="Compare a model's scores with books.json.")
    parser.add_argument("--model", required=True, help="e.g. claude-haiku-5-5")
    parser.add_argument("--count", type=int, default=SAMPLE, help=f"books to test (default {SAMPLE})")
    args = parser.parse_args()

    books = load_json("books.json")
    catalog = load_catalog()
    genres = load_json("genres.json")
    parent_of = {node["id"]: node["parent"] for node in genres["nodes"]}
    forms = genres["forms"]
    rubric = (DATA / "scoring-rubric.md").read_text(encoding="utf-8")

    # well-known books only: a "low confidence" original says little about a new model
    pool = sorted((b for b in books if b["confidence"] == "high"), key=lambda b: b["id"])
    sample = random.Random(SEED).sample(pool, min(args.count, len(pool)))
    original = {b["slug"]: b for b in sample}

    claude = Claude(args.model)
    results = {}

    def work(book):
        row = catalog[book_slug(book["title"], book["author"])]
        return score_one(claude, rubric, row, catalog, parent_of, forms)

    def on_done(book, outcome):
        record, problems = outcome
        if record is None:
            print(f"  x {book['title']}: {problems[0]}")
            return
        results[book["slug"]] = record
        print(f"  + {book['title']}")

    print(f"Re-scoring {len(sample)} books with {args.model}...\n")
    run_jobs(sample, work, on_done)
    if not results:
        print("No results.")
        return

    # compare
    per_metric = {m: [] for m in CORE_METRICS + CONDITIONAL_METRICS}
    per_book, same_main, tag_overlap = [], 0, []
    for slug, new in results.items():
        old = original[slug]
        diffs = []
        for m in per_metric:
            a, b = old["metrics"].get(m), new["metrics"].get(m)
            if a is not None and b is not None:
                per_metric[m].append(abs(a - b))
                diffs.append(abs(a - b))
        per_book.append((statistics.mean(diffs), old["title"]))
        same_main += old["primary"][0] in new["primary"]
        old_tags, new_tags = set(old["primary"] + old["influence"]), set(new["primary"] + new["influence"])
        tag_overlap.append(len(old_tags & new_tags) / len(old_tags | new_tags))

    everything = [d for values in per_metric.values() for d in values]
    print(f"\n{args.model} vs your existing scores ({len(results)} books)\n")
    print(f"  Average difference, all metrics: {statistics.mean(everything):.1f} points (0-100 scale)")
    for m, values in per_metric.items():
        if values:
            print(f"    {m:<22} {statistics.mean(values):5.1f}")
    print(f"\n  Main genre kept:   {same_main}/{len(results)} books")
    print(f"  Genre tag overlap: {100 * statistics.mean(tag_overlap):.0f}% on average")
    print("\n  Biggest differences:")
    for diff, title in sorted(per_book, reverse=True)[:5]:
        print(f"    {diff:5.1f}  {title}")
    print(f"\n  API use: {claude.summary()}")

    out = DATA / "model_test"
    out.mkdir(exist_ok=True)
    (out / f"{args.model}.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"  Saved to data/model_test/{args.model}.json")


if __name__ == "__main__":
    main()
