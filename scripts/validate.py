"""
validate.py - checks data/books.json and builds data/series.json.

Run from the project folder:   python scripts/validate.py

Sources of truth:
  data/books.csv    title, author, series, series number and form of every book
  data/genres.json  the genre tree and the allowed forms
  data/books.json   the scored books (what the AI returned)

It stops on real errors (unknown genre, score out of range, a book that isn't
in books.csv...) and auto-fixes harmless things:
  1. a book without a number id gets the next free number (ids never change after that)
  2. every book gets a readable slug made from title + author
  3. form and series info are copied from books.csv
  4. a parent genre is removed when one of its children is also tagged
If there are no errors, it saves books.json and rebuilds series.json.
"""

import difflib
import json
import shutil

from common import DATA, book_slug, load_catalog, load_json, make_slug, parse_position, save_json

CORE_METRICS = [
    "momentum", "prose_density", "structural_complexity", "abstraction",
    "interiority", "tone", "emotional_intensity", "humor", "scope",
]
CONDITIONAL_METRICS = ["plot_vs_character", "moral_ambiguity", "prescriptiveness", "rigor"]
REQUIRED_FIELDS = ["title", "author", "year", "form", "tagline",
                   "primary", "influence", "metrics", "confidence"]
CONFIDENCE_LEVELS = ["high", "medium", "low"]
FIELD_ORDER = ["id", "slug", "title", "author", "year", "form", "series_id", "series_position",
               "tagline", "primary", "influence", "metrics", "confidence", "note"]


def ancestors(genre_id, parent_of):
    """All genres above this one in the tree, e.g. dark_academia -> campus..., literary..."""
    result = []
    parent = parent_of.get(genre_id)
    while parent is not None:
        result.append(parent)
        parent = parent_of.get(parent)
    return result


def check_book(book, catalog, parent_of, forms, errors, fixes):
    title = book.get("title", "<no title>")

    # 1. required fields
    missing = [f for f in REQUIRED_FIELDS if f not in book]
    for field in missing:
        errors.append(f"{title}: missing field '{field}'")
    if missing:
        return  # no point checking the rest of a broken record

    # 2. the book must exist in books.csv (catches titles the AI changed)
    book["slug"] = book_slug(title, book["author"])
    row = catalog.get(book["slug"])
    if row is None:
        same_author = [r["title"] for r in catalog.values() if r["author"] == book["author"]]
        guess = (difflib.get_close_matches(title, same_author, n=1, cutoff=0.3)
                 or difflib.get_close_matches(title, [r["title"] for r in catalog.values()], n=1))
        hint = f" - did you mean '{guess[0]}'?" if guess else ""
        errors.append(f"{title} ({book['author']}): not found in books.csv{hint}")
        return

    # 3. form: books.csv decides, unless it says 'choose'
    if row["form"] != "choose" and book["form"] != row["form"]:
        fixes.append(f"{title}: form '{book['form']}' -> '{row['form']}' (from books.csv)")
        book["form"] = row["form"]
    if book["form"] not in forms:
        errors.append(f"{title}: unknown form '{book['form']}'")

    # 4. series: copied from books.csv (the id is filled in later, in main)
    book["_series_name"] = row["series"] or None
    book["series_position"] = parse_position(row["series_number"])

    # 5. confidence
    if book["confidence"] not in CONFIDENCE_LEVELS:
        errors.append(f"{title}: confidence must be one of {CONFIDENCE_LEVELS}")

    # 6. genre tags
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

    # 7. metrics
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


def assign_book_ids(books, fixes):
    """Existing number ids are kept forever; new books get the next free number."""
    used = [b["id"] for b in books if isinstance(b.get("id"), int)]
    next_id = max(used, default=0) + 1
    for book in books:
        if not isinstance(book.get("id"), int):
            fixes.append(f"{book['title']}: assigned book id {next_id}")
            book["id"] = next_id
            next_id += 1


def build_series(books, old_series, errors, fixes):
    """Every series with at least one scored book gets an entry, even with only one volume.
    Series ids work like book ids: kept forever, new series get the next free number."""
    id_of = {s["name"]: s["id"] for s in old_series}
    next_id = max(id_of.values(), default=0) + 1

    volumes = {}
    for book in books:
        name = book.pop("_series_name", None)
        if name is None:
            book["series_id"] = None
            continue
        if name not in id_of:
            fixes.append(f"new series '{name}': assigned series id {next_id}")
            id_of[name] = next_id
            next_id += 1
        book["series_id"] = id_of[name]
        volumes.setdefault(name, []).append(book)

    series = []
    for name, members in volumes.items():
        members.sort(key=lambda b: b["series_position"])
        positions = [b["series_position"] for b in members]
        for p in set(positions):
            if positions.count(p) > 1:
                errors.append(f"series '{name}': more than one book at position {p}")
        series.append({
            "id": id_of[name],
            "slug": make_slug(name),
            "name": name,
            "volumes": [{"book_id": b["id"], "position": b["series_position"], "title": b["title"]}
                        for b in members],
        })
    series.sort(key=lambda s: s["id"])
    return series


def main():
    genres = load_json("genres.json")
    parent_of = {node["id"]: node["parent"] for node in genres["nodes"]}
    forms = genres["forms"]
    catalog = load_catalog()
    books = load_json("books.json")
    old_series = load_json("series.json", default=[])

    errors, fixes = [], []
    for book in books:
        check_book(book, catalog, parent_of, forms, errors, fixes)
    if not errors:
        assign_book_ids(books, fixes)
        series = build_series(books, old_series, errors, fixes)

    # duplicates: same id, or the same book added twice
    seen_ids, seen_slugs = set(), set()
    for book in books:
        if book.get("id") in seen_ids:
            errors.append(f"two books share id {book['id']}")
        if book.get("slug") in seen_slugs:
            errors.append(f"duplicate book: {book['title']} by {book['author']}")
        seen_ids.add(book.get("id"))
        seen_slugs.add(book.get("slug"))

    print(f"Checked {len(books)} books ({len(books)} of {len(catalog)} in books.csv are scored).\n")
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
        return

    books = [{key: book.get(key) for key in FIELD_ORDER} for book in books]  # tidy field order
    save_json("books.json", books)
    save_json("series.json", series)

    # the website only sees the docs/ folder, so give it a copy of the data
    site_data = DATA.parent / "docs" / "data"
    site_data.mkdir(parents=True, exist_ok=True)
    for name in ["books.json", "series.json", "genres.json", "covers.json", "colors.json", "lists.json", "featured.json",
                 "genre_descriptions.json", "series_descriptions.json", "start.json"]:
        if not (DATA / name).exists():
            continue
        if name == "books.json":
            # the site's copy leaves out what only the scoring needs and skips the line breaks:
            # every page downloads this file, so smaller means faster
            site_books = [{k: v for k, v in book.items() if k not in ("note", "confidence")} for book in books]
            (site_data / name).write_text(json.dumps(site_books, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        else:
            shutil.copy(DATA / name, site_data / name)

    print(f"No errors. Saved books.json and series.json ({len(series)} series), copied data to docs/data/.")

    # lists and front-page books point to books by slug; warn if one isn't scored (yet)
    scored = {book["slug"] for book in books}
    for lst in load_json("lists.json", default=[]):
        for slug in lst["books"]:
            if slug not in scored:
                print(f"  ! list '{lst['title']}': '{slug}' is not in books.json, it will be skipped")
    start = load_json("start.json", default={})
    for slug in dict.fromkeys(start.get("shelf", []) + start.get("pool", [])):
        if slug not in scored:
            print(f"  ! start page: '{slug}' is not in books.json, it will be skipped")
    for item in load_json("featured.json", default=[]):
        if item["book"] not in scored:
            print(f"  ! front page: '{item['book']}' is not in books.json, it will be skipped")


if __name__ == "__main__":
    main()
