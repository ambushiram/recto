"""
score_books.py - scores every unscored book in data/books.csv through the Claude API,
one book per request, using data/scoring-rubric.md.

Run from the project folder:
  python scripts/score_books.py --dry-run     # how many books are waiting, rough cost, no API call
  python scripts/score_books.py --limit 3     # try a few first
  python scripts/score_books.py               # score everything that's waiting

Then, as before:
  python scripts/add_scores.py
  python scripts/validate.py

How it works:
  - Each book is checked the same way validate.py checks it (genres, score ranges, exact
    title/author...). A bad answer is sent back with the problems listed, up to 3 tries.
  - Every finished book is saved immediately to data/incoming/api_<date>.json, so stopping
    (Ctrl+C, no credit, crash) loses nothing: run the same command again to continue.
  - Books that fail 3 times are listed in data/incoming/failed.txt and skipped; look at them
    by hand, or run the script again later to retry them.
"""

import argparse
import copy
import datetime
import json

from claude_api import DEFAULT_MODEL, PRICES, Claude, EmptyAnswer, extract_json, run_jobs
from common import DATA, book_slug, load_catalog, load_json
from validate import check_book

TRIES = 3
SOFT_LIMITS = {"tagline": 15, "note": 20}  # words; over the limit = retry, but accepted on the last try


def already_done():
    """Slugs that are scored (books.json) or scored but not yet added (data/incoming/*.json)."""
    done = {book_slug(b["title"], b["author"]) for b in load_json("books.json", default=[])}
    for path in (DATA / "incoming").glob("*.json"):
        try:
            records = extract_json(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
        done |= {book_slug(r.get("title", ""), r.get("author", "")) for r in records}
    return done


def check(record, row, catalog, parent_of, forms):
    """Returns (errors, warnings). Errors must be fixed; warnings only cause a retry."""
    errors, warnings = [], []
    if not isinstance(record, dict):
        return ["the answer must be one JSON object inside an array"], []
    if record.get("title") != row["title"]:
        errors.append(f"title must be exactly \"{row['title']}\", got \"{record.get('title')}\"")
    if record.get("author") != row["author"]:
        errors.append(f"author must be exactly \"{row['author']}\", got \"{record.get('author')}\"")
    if errors:
        return errors, warnings

    # the same checks validate.py runs (on a copy, because check_book tidies the record)
    fixes = []
    check_book(copy.deepcopy(record), catalog, parent_of, forms, errors, fixes)
    if not isinstance(record.get("year"), int):
        errors.append(f"year must be a whole number, got {record.get('year')}")

    for field, limit in SOFT_LIMITS.items():
        words = len(str(record.get(field, "")).split())
        if words > limit:
            warnings.append(f"{field} has {words} words, the limit is {limit}")
    return errors, warnings


def tidy(record):
    """Rounds metrics to the nearest 5 (the rubric asks for multiples of 5)."""
    for key, value in record.get("metrics", {}).items():
        if isinstance(value, int) and value % 5:
            record["metrics"][key] = min(100, 5 * round(value / 5))
    return record


def score_one(claude, rubric, row, catalog, parent_of, forms):
    """Returns (record or None, list of problems from the last try)."""
    line = f"{row['title']} | {row['author']} | {row['form']}"
    messages = [{"role": "user", "content":
                 f"Score this one book. Return a JSON array containing exactly one record.\n\n{line}"}]
    problems = []
    for attempt in range(1, TRIES + 1):
        try:
            answer = claude.ask(rubric, messages)
        except EmptyAnswer as error:
            problems = [str(error)]
            continue  # ask again from scratch
        try:
            records = extract_json(answer)
            record = records[0] if isinstance(records, list) and len(records) == 1 else records
            errors, warnings = check(record, row, catalog, parent_of, forms)
        except (ValueError, IndexError, KeyError, TypeError) as error:
            record, errors, warnings = None, [f"could not read the answer as JSON ({error})"], []

        if not errors and (not warnings or attempt == TRIES):
            return tidy(record), warnings
        problems = errors + warnings
        messages += [
            {"role": "assistant", "content": answer},
            {"role": "user", "content": "That record has problems:\n- " + "\n- ".join(problems)
             + "\nReturn the corrected JSON array (one record) and nothing else."},
        ]
    return None, problems


def main():
    parser = argparse.ArgumentParser(description="Score unscored books from books.csv via the Claude API.")
    parser.add_argument("--limit", type=int, help="only score this many books")
    parser.add_argument("--dry-run", action="store_true", help="show what would happen, no API calls")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"default: {DEFAULT_MODEL}")
    parser.add_argument("--workers", type=int, default=4, help="requests at the same time (default 4)")
    args = parser.parse_args()

    catalog = load_catalog()
    genres = load_json("genres.json")
    parent_of = {node["id"]: node["parent"] for node in genres["nodes"]}
    forms = genres["forms"]
    rubric = (DATA / "scoring-rubric.md").read_text(encoding="utf-8")

    done = already_done()
    todo = [row for slug, row in catalog.items() if slug not in done]
    print(f"{len(catalog)} books in books.csv, {len(catalog) - len(todo)} scored or waiting in "
          f"data/incoming/, {len(todo)} to score.")
    if args.limit:
        todo = todo[:args.limit]
    if not todo:
        print("Nothing to do.")
        return

    if args.dry_run:
        prices = PRICES.get(args.model)
        if prices:
            rubric_tokens = len(rubric) / 3.5  # rough: ~3.5 characters per token
            per_book = (rubric_tokens * prices["cache_read"] + 150 * prices["input"]
                        + 450 * prices["output"]) / 1_000_000
            print(f"Would score {len(todo)} books with {args.model}: roughly ${per_book * len(todo):.2f} "
                  f"(about ${per_book:.4f} per book, more if some need retries).")
        for row in todo[:10]:
            print(f"  - {row['title']} | {row['author']} | {row['form']}")
        if len(todo) > 10:
            print(f"  ... and {len(todo) - 10} more")
        return

    claude = Claude(args.model)
    incoming = DATA / "incoming"
    incoming.mkdir(exist_ok=True)
    stamp = f"{datetime.datetime.now():%Y-%m-%d_%H%M%S}"
    out_path = incoming / f"api_{stamp}.json"
    extra = 2
    while out_path.exists():  # never overwrite an earlier run's file
        out_path = incoming / f"api_{stamp}_{extra}.json"
        extra += 1
    failed_path = incoming / "failed.txt"
    results, failed = [], []

    def work(row):
        return score_one(claude, rubric, row, catalog, parent_of, forms)

    def on_done(row, outcome):
        record, problems = outcome
        number = len(results) + len(failed) + 1
        if record is None:
            failed.append(row)
            with open(failed_path, "a", encoding="utf-8") as f:
                f.write(f"{row['title']} | {row['author']} | {row['form']}   -> {'; '.join(problems)}\n")
            print(f"  x [{number}/{len(todo)}] {row['title']}: failed ({problems[0]})")
            return
        results.append(record)
        # rewrite the whole file each time, so it's always complete, valid JSON
        out_path.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
        flag = f"  ({'; '.join(problems)})" if problems else ""
        print(f"  + [{number}/{len(todo)}] {row['title']}  [{record['confidence']}]{flag}")

    print(f"Scoring {len(todo)} books with {claude.model}, {args.workers} at a time. Ctrl+C stops safely.\n")
    finished = run_jobs(todo, work, on_done, workers=args.workers)

    print(f"\n{'Done' if finished else 'Stopped'}: {len(results)} scored, {len(failed)} failed. "
          f"API use: {claude.summary()}.")
    if results:
        print(f"Saved to data/incoming/{out_path.name}. Next: python scripts/add_scores.py, "
              f"then python scripts/validate.py")
    if failed:
        print("Failed books are listed in data/incoming/failed.txt.")
    if not finished:
        print("Run the same command again to continue where it stopped.")


if __name__ == "__main__":
    main()
