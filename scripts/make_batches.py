"""
make_batches.py - splits the books that still need scoring into batches.

Run from the project folder:   python scripts/make_batches.py

It compares data/books.csv (every book that should be on the site) with
data/books.json (the books already scored), and writes the missing ones into
data/batches/batch_01.txt, batch_02.txt, ... - one line per book:
    Title | Author | form

To score a batch: open a new chat, paste data/scoring-rubric.md, then paste one
batch file. Add the JSON you get back to books.json and run validate.py.
"""

from common import DATA, book_slug, load_catalog, load_json

BATCH_SIZE = 25


def main():
    catalog = load_catalog()
    scored = {book_slug(b["title"], b["author"]) for b in load_json("books.json", default=[])}
    todo = [row for slug, row in catalog.items() if slug not in scored]

    folder = DATA / "batches"
    folder.mkdir(exist_ok=True)
    for old in folder.glob("batch_*.txt"):  # start fresh each time
        old.unlink()

    for start in range(0, len(todo), BATCH_SIZE):
        batch = todo[start:start + BATCH_SIZE]
        number = start // BATCH_SIZE + 1
        lines = [f"{r['title']} | {r['author']} | {r['form']}" for r in batch]
        (folder / f"batch_{number:02d}.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")

    batches = -(-len(todo) // BATCH_SIZE)  # rounds up
    print(f"{len(catalog)} books in books.csv, {len(scored)} scored, {len(todo)} to go.")
    print(f"Wrote {batches} batch files to data/batches/.")


if __name__ == "__main__":
    main()
