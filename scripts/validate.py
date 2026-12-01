"""
validate.py - checks data/books.json against the rules of the project.

Run from the project folder:   python scripts/validate.py

It stops on real errors (unknown genre, score out of range, missing field...)
and auto-fixes harmless things:
  1. a book without a number id gets the next free number (ids never change after that)
  2. every book gets a readable slug made from title + author, used to spot duplicates
  3. a parent genre is removed when one of its children is also tagged
If it fixed something and found no errors, it saves the fixed books.json.
"""

import json
import re
from pathlib import Path

DATA = Path(__file__).parent.parent / "data"

CORE_METRICS = [
    "momentum", "prose_density", "structural_complexity", "abstraction",
    "interiority", "tone", "emotional_intensity", "humor", "scope",
]
CONDITIONAL_METRICS = ["plot_vs_character", "moral_ambiguity", "prescriptiveness", "rigor"]
REQUIRED_FIELDS = ["title", "author", "year", "form", "tagline",
                   "primary", "influence", "metrics", "confidence"]
CONFIDENCE_LEVELS = ["high", "medium", "low"]


def make_slug(text):
    """'Harry Potter and the Philosopher's Stone' -> 'harry_potter_and_the_philosophers_stone'"""
    text = text.lower().replace("'", "").replace("’", "").replace("&", "and")
    text = re.sub(r"[^a-z0-9]+", "_", text)  # anything that isn't a letter or digit becomes _
    return text.strip("_")


def ancestors(genre_id, parent_of):
    """All genres above this one in the tree, e.g. dark_academia -> campus..., literary..."""
    result = []
    parent = parent_of.get(genre_id)
    while parent is not None:
        result.append(parent)
        parent = parent_of.get(parent)
    return result


def check_book(book, parent_of, forms, errors, fixes):
    title = book.get("title", "<no title>")

    # 1. required fields
    for field in REQUIRED_FIELDS:
        if field not in book:
            errors.append(f"{title}: missing field '{field}'")
    if errors and errors[-1].startswith(title):
        return  # no point checking the rest of a broken record

    # 2. readable slug from title + author (the number id is handled in main)
    slug = make_slug(title) + "__" + make_slug(book["author"])
    if book.get("slug") != slug:
        book["slug"] = slug

    # 3. form and confidence
    if book["form"] not in forms:
        errors.append(f"{title}: unknown form '{book['form']}'")
    if book["confidence"] not in CONFIDENCE_LEVELS:
        errors.append(f"{title}: confidence must be one of {CONFIDENCE_LEVELS}")

    # 4. genre tags
    primary, influence = book["primary"], book["influence"]
    if not 1 <= len(primary) <= 3:
        errors.append(f"{title}: needs 1-3 primary tags, has {len(primary)}")
    if len(influence) > 3:
        errors.append(f"{title}: max 3 influence tags, has {len(influence)}")
    for tag in primary + influence:
        if tag not in parent_of:
            errors.append(f"{title}: unknown genre '{tag}'")
    for tag in set(primary) & set(influence):
        errors.append(f"{title}: '{tag}' is in both primary and influence")

    # remove a tag when one of its children is also tagged (parent is inherited anyway)
    all_tags = [t for t in primary + influence if t in parent_of]
    redundant = {a for t in all_tags for a in ancestors(t, parent_of)} & set(all_tags)
    for tag in redundant:
        fixes.append(f"{title}: removed '{tag}' (a sub-genre of it is already tagged)")
    book["primary"] = [t for t in primary if t not in redundant]
    book["influence"] = [t for t in influence if t not in redundant]

    # 5. metrics
    metrics = book["metrics"]
    for key in metrics:
        if key not in CORE_METRICS + CONDITIONAL_METRICS:
            errors.append(f"{title}: unknown metric '{key}'")
    for key in CORE_METRICS + CONDITIONAL_METRICS:
        value = metrics.get(key, "missing")
        if value is None and key in CONDITIONAL_METRICS:
            continue  # null is allowed for conditional metrics
        if not isinstance(value, int) or not 0 <= value <= 100:
            errors.append(f"{title}: metric '{key}' must be a whole number 0-100, got {value}")


def main():
    genres = json.loads((DATA / "genres.json").read_text(encoding="utf-8"))
    parent_of = {node["id"]: node["parent"] for node in genres["nodes"]}
    forms = genres["forms"]

    books_path = DATA / "books.json"
    books = json.loads(books_path.read_text(encoding="utf-8"))

    errors, fixes = [], []
    for book in books:
        check_book(book, parent_of, forms, errors, fixes)

    # number ids: keep existing ones forever, give new books the next free number
    used = [b["id"] for b in books if isinstance(b.get("id"), int)]
    next_id = max(used, default=0) + 1
    for i, book in enumerate(books):
        if not isinstance(book.get("id"), int):
            fixes.append(f"{book.get('title')}: assigned id {next_id}")
            book["id"] = next_id
            next_id += 1
        # put id and slug at the top of each record so the file stays readable
        books[i] = {"id": book["id"], "slug": book.get("slug"),
                    **{k: v for k, v in book.items() if k not in ("id", "slug")}}

    # duplicates: same id, or same title + author (the same book added twice)
    seen_ids, seen_slugs = set(), set()
    for book in books:
        if book["id"] in seen_ids:
            errors.append(f"two books share id {book['id']}")
        if book["slug"] in seen_slugs:
            errors.append(f"duplicate book: {book['title']} by {book['author']}")
        seen_ids.add(book["id"])
        seen_slugs.add(book["slug"])

    print(f"Checked {len(books)} books.\n")
    if fixes:
        print(f"Fixed automatically ({len(fixes)}):")
        for line in fixes:
            print("  ~", line)
        print()
    if errors:
        print(f"ERRORS ({len(errors)}) - fix these in books.json and run again:")
        for line in errors:
            print("  x", line)
        print("\nNothing was saved.")
    elif fixes:
        books_path.write_text(json.dumps(books, indent=2, ensure_ascii=False), encoding="utf-8")
        print("No errors. Saved the fixed books.json.")
    else:
        print("No errors, nothing to fix. All good.")


if __name__ == "__main__":
    main()