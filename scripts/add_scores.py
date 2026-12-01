"""
add_scores.py - adds scored batches to data/books.json.

1. Save what the AI gives you as a file in data/incoming/  (any name ending in .json,
   e.g. batch_01.json). Paste the whole answer - ```json fences are fine.
2. Run from the project folder:   python scripts/add_scores.py
3. Then run:                      python scripts/validate.py

Books already in books.json are skipped, so adding the same file twice does no harm.
Files that were added are moved to data/incoming/done/.
"""

import json

from common import DATA, book_slug, load_json, save_json


def read_records(path):
    text = path.read_text(encoding="utf-8")
    start, end = text.find("["), text.rfind("]")  # ignore anything around the JSON list
    if start == -1 or end == -1:
        raise ValueError("no JSON list found - did the whole answer get pasted?")
    return json.loads(text[start:end + 1])


def main():
    incoming = DATA / "incoming"
    done = incoming / "done"
    incoming.mkdir(exist_ok=True)
    done.mkdir(exist_ok=True)

    books = load_json("books.json", default=[])
    known = {book_slug(b["title"], b["author"]) for b in books}
    files = sorted(incoming.glob("*.json"))
    if not files:
        print("No files in data/incoming/. Save the AI's answer there as a .json file first.")
        return

    total = 0
    for path in files:
        try:
            records = read_records(path)
        except Exception as error:
            print(f"  x {path.name}: could not read it ({error}). Fix the file and run again.")
            continue
        added = 0
        for record in records:
            slug = book_slug(record.get("title", ""), record.get("author", ""))
            if slug in known:
                continue
            record.pop("id", None)  # validate.py hands out the number ids
            books.append(record)
            known.add(slug)
            added += 1
        path.rename(done / path.name)
        print(f"  + {path.name}: {added} new books ({len(records) - added} already there)")
        total += added

    save_json("books.json", books)
    print(f"\nAdded {total} books. books.json now has {len(books)}. Next: python scripts/validate.py")


if __name__ == "__main__":
    main()
