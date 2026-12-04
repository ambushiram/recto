"""
score_books.py - scores every unscored book in data/books.csv through the Claude API,
one book per request, using data/scoring-rubric.md.

Run from the project folder:
  python scripts/score_books.py --dry-run     # how many books are waiting, rough cost, no API call
  python scripts/score_books.py --limit 3     # try a few first
  python scripts/score_books.py               # score everything that's waiting, right now

Half price, for big runs (answers arrive within 24 hours, usually much sooner):
  python scripts/score_books.py --batch       # sends every waiting book as one batch
  python scripts/score_books.py --collect     # later: fetches the answers, checks and saves them
  Books whose batch answer fails the checks are retried the normal way during --collect.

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


BATCHES = DATA / "api_batches"  # batches sent but not collected yet (one small file each)


def pending_batches():
    BATCHES.mkdir(exist_ok=True)
    return sorted(BATCHES.glob("*.json"))


def already_done():
    """Slugs that are scored (books.json), scored but not yet added (data/incoming/*.json),
    or waiting in a batch that hasn't been collected."""
    done = {book_slug(b["title"], b["author"]) for b in load_json("books.json", default=[])}
    for path in (DATA / "incoming").glob("*.json"):
        try:
            records = extract_json(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
        done |= {book_slug(r.get("title", ""), r.get("author", "")) for r in records}
    for path in pending_batches():
        rows = json.loads(path.read_text(encoding="utf-8"))["books"].values()
        done |= {book_slug(r["title"], r["author"]) for r in rows}
    return done


def new_output_path():
    incoming = DATA / "incoming"
    incoming.mkdir(exist_ok=True)
    stamp = f"{datetime.datetime.now():%Y-%m-%d_%H%M%S}"
    path, extra = incoming / f"api_{stamp}.json", 2
    while path.exists():  # never overwrite an earlier run's file
        path, extra = incoming / f"api_{stamp}_{extra}.json", extra + 1
    return path


def send_batch(claude, rubric, todo):
    requests = [(f"b{i}", claude.params(rubric, first_message(row))) for i, row in enumerate(todo)]
    batch_id = claude.send_batch(requests)
    info = {"batch_id": batch_id, "model": claude.model, "sent": f"{datetime.datetime.now():%Y-%m-%d %H:%M}",
            "books": {cid: row for (cid, _), row in zip(requests, todo)}}
    (BATCHES / f"{batch_id}.json").write_text(json.dumps(info, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Sent {len(todo)} books as batch {batch_id} (half price).")
    print("Answers usually arrive within an hour or two, at most 24 hours. Then run:")
    print("  python scripts/score_books.py --collect")


def collect(rubric, catalog, parent_of, forms):
    files = pending_batches()
    if not files:
        print("No batches waiting. Send one with --batch.")
        return
    collected = False
    for path in files:
        info = json.loads(path.read_text(encoding="utf-8"))
        claude = Claude(info["model"])
        finished, counts = claude.batch_status(info["batch_id"])
        if not finished:
            print(f"Batch {info['batch_id']} (sent {info['sent']}): not finished yet, "
                  f"{counts['processing']} of {len(info['books'])} still processing. Try again later.")
            continue

        results, failed, retry = [], [], []
        for cid, answer, problem in claude.batch_answers(info["batch_id"]):
            row = info["books"].get(cid)
            if row is None:
                continue
            if answer is not None:
                record, errors, warnings = read_answer(answer, row, catalog, parent_of, forms)
                if not errors:
                    results.append(tidy(record))
                    note = f"  ({'; '.join(warnings)})" if warnings else ""
                    print(f"  + {row['title']}{note}")
                    continue
            retry.append((row, answer))  # failed the checks or no answer: fix it the normal way

        if retry:
            print(f"\n{len(retry)} answers need another try; asking again one by one...")

            def work(item):
                row, answer = item
                return score_one(claude, rubric, row, catalog, parent_of, forms, first_answer=answer)

            def on_done(item, outcome):
                row, _ = item
                record, problems = outcome
                if record is None:
                    failed.append(row)
                    with open(DATA / "incoming" / "failed.txt", "a", encoding="utf-8") as f:
                        f.write(f"{row['title']} | {row['author']} | {row['form']}   -> {'; '.join(problems)}\n")
                    print(f"  x {row['title']}: failed ({problems[0]})")
                else:
                    results.append(record)
                    print(f"  + {row['title']} (on retry)")

            if not run_jobs(retry, work, on_done):
                print("Stopped. The batch stays waiting; run --collect again to finish it.")
                if results:
                    out = new_output_path()
                    out.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
                    print(f"Saved the {len(results)} finished books to data/incoming/{out.name}.")
                return

        if results:
            out = new_output_path()
            out.write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
            print(f"\nBatch {info['batch_id']}: {len(results)} scored, {len(failed)} failed. "
                  f"API use: {claude.summary()}. Saved to data/incoming/{out.name}.")
        path.unlink()  # collected: forget the batch
        collected = True
    if collected:
        print("Next: python scripts/add_scores.py, then python scripts/validate.py")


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


def first_message(row):
    line = f"{row['title']} | {row['author']} | {row['form']}"
    return [{"role": "user", "content":
             f"Score this one book. Return a JSON array containing exactly one record.\n\n{line}"}]


def read_answer(answer, row, catalog, parent_of, forms):
    """(record, errors, warnings) for one answer."""
    try:
        records = extract_json(answer)
        record = records[0] if isinstance(records, list) and len(records) == 1 else records
        errors, warnings = check(record, row, catalog, parent_of, forms)
    except (ValueError, IndexError, KeyError, TypeError) as error:
        record, errors, warnings = None, [f"could not read the answer as JSON ({error})"], []
    return record, errors, warnings


def score_one(claude, rubric, row, catalog, parent_of, forms, first_answer=None):
    """Returns (record or None, list of problems from the last try).
    first_answer: an answer that already exists (from a batch) to start from."""
    messages = first_message(row)
    problems = []
    for attempt in range(1, TRIES + 1):
        if attempt == 1 and first_answer is not None:
            answer = first_answer
        else:
            try:
                answer = claude.ask(rubric, messages)
            except EmptyAnswer as error:
                problems = [str(error)]
                continue  # ask again from scratch
        record, errors, warnings = read_answer(answer, row, catalog, parent_of, forms)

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
    parser.add_argument("--batch", action="store_true", help="send waiting books as one half-price batch")
    parser.add_argument("--collect", action="store_true", help="fetch and save the answers of sent batches")
    args = parser.parse_args()

    catalog = load_catalog()
    genres = load_json("genres.json")
    parent_of = {node["id"]: node["parent"] for node in genres["nodes"]}
    forms = genres["forms"]
    rubric = (DATA / "scoring-rubric.md").read_text(encoding="utf-8")

    if args.collect:
        collect(rubric, catalog, parent_of, forms)
        return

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
                  f"(about ${per_book:.4f} per book, more if some need retries); "
                  f"about ${per_book * len(todo) / 2:.2f} with --batch.")
        for row in todo[:10]:
            print(f"  - {row['title']} | {row['author']} | {row['form']}")
        if len(todo) > 10:
            print(f"  ... and {len(todo) - 10} more")
        return

    claude = Claude(args.model)
    if args.batch:
        send_batch(claude, rubric, todo)
        return
    out_path = new_output_path()
    failed_path = DATA / "incoming" / "failed.txt"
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
