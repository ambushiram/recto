"""
fetch_covers.py - finds a cover image for every scored book on Open Library.

Run from the project folder:
  python scripts/fetch_covers.py            # books without a cover yet
  python scripts/fetch_covers.py --redo 3   # look again for these book ids (e.g. after a report)

Saves data/covers.json as { book id: image url } and copies it to docs/data/.
Books that already have a cover are skipped, unless named with --redo.
To set a cover by hand, edit its url in data/covers.json (find it on openlibrary.org),
then delete that book's line in data/colors.json and run fetch_colors.py.

How a cover is chosen:
  1. search Open Library for the book; keep the top 3 works by the same author
  2. in each work, collect editions that have a cover, are in English (or don't say),
     and whose title matches the book's title (this skips study guides, omnibus volumes,
     translations and other books by the same author)
  3. take the work with the most such editions (the real one, usually), and from it the
     cover of a modern edition: with an ISBN, language stated, newest first. Old library
     scans without an ISBN are often plain cloth bindings, so they come last.
  4. if nothing matches, fall back to the first search result with any cover
"""

import argparse
import json
import re
import shutil
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

# Use the computer's own trusted certificates (Windows/macOS), like the browser does.
# Fixes "CERTIFICATE_VERIFY_FAILED" when antivirus or a network inspects secure connections.
try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass  # not installed: Python's own certificate list is used

from common import DATA, load_json, save_json

OPEN_LIBRARY = "https://openlibrary.org"
COVER = "https://covers.openlibrary.org/b/id/{}-L.jpg"
HEADERS = {"User-Agent": "recto student project (book recommendation demo)"}
WORKS_TO_CHECK = 3
EDITION_PAGES = 2  # 200 editions per page; enough for even the most reprinted classics


def get_json(path, params=None, tries=5):
    """Fetches from Open Library; if it's busy or limits our requests, waits and tries again."""
    url = OPEN_LIBRARY + path + ("?" + urllib.parse.urlencode(params) if params else "")
    request = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(1, tries + 1):
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            if error.code not in (429, 500, 502, 503, 504) or attempt == tries:
                raise
        except urllib.error.URLError:
            if attempt == tries:
                raise
        time.sleep(3 * attempt)  # 3s, 6s, 9s, 12s


def simple(text):
    """'Les Misérables: Part 1' -> 'lesmiserables'. For comparing titles and names."""
    text = unicodedata.normalize("NFD", (text or "").split(":")[0])
    text = "".join(c for c in text if not unicodedata.combining(c)).lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]", "", text)


def matching_editions(work_key, wanted_title):
    """Editions of one work with a cover, in English (or no language given), same title."""
    found = []
    for page in range(EDITION_PAGES):
        data = get_json(f"{work_key}/editions.json", {"limit": 200, "offset": page * 200})
        entries = data.get("entries", [])
        for edition in entries:
            covers = [c for c in edition.get("covers", []) if c and c > 0]
            languages = [lang["key"] for lang in edition.get("languages", [])]
            if not covers:
                continue
            if languages and "/languages/eng" not in languages:
                continue
            if simple(edition.get("title")) != wanted_title:
                continue
            year = re.search(r"\d{4}", str(edition.get("publish_date", "")))
            found.append({
                "cover": covers[0],
                "has_isbn": bool(edition.get("isbn_13") or edition.get("isbn_10")),
                "says_english": bool(languages),
                "year": int(year.group()) if year else 0,
            })
        if len(entries) < 200:
            break
        time.sleep(0.3)
    return found


def best_cover(found):
    """Modern editions first: has an ISBN, states its language, newest, latest upload."""
    found.sort(key=lambda e: (e["has_isbn"], e["says_english"], e["year"], e["cover"]), reverse=True)
    return COVER.format(found[0]["cover"])


def find_cover(title, author):
    wanted = simple(title)
    last_name = simple(author.split()[-1])
    results = get_json("/search.json", {
        "q": f"{title.split(':')[0]} {author}", "limit": 10,
        "fields": "key,title,author_name,cover_i",
    }).get("docs", [])
    by_author = [d for d in results if any(last_name in simple(a) for a in d.get("author_name", []))]

    best = []
    for work in by_author[:WORKS_TO_CHECK]:
        found = matching_editions(work["key"], wanted)
        if len(found) > len(best):
            best = found
        time.sleep(0.3)
    if best:
        return best_cover(best)

    # fallback: the old way, any cover at all, but a work with the same title first
    candidates = by_author or results
    candidates = sorted(candidates, key=lambda d: simple(d.get("title")) != wanted)
    for doc in candidates:
        if doc.get("cover_i"):
            return COVER.format(doc["cover_i"])
    return None


def main():
    parser = argparse.ArgumentParser(description="Find book covers on Open Library.")
    parser.add_argument("--redo", nargs="+", type=int, default=[], metavar="ID",
                        help="look again for these book ids, replacing their current cover")
    args = parser.parse_args()

    books = load_json("books.json")
    covers = load_json("covers.json", default={})
    colours = load_json("colors.json", default={})
    known_ids = {b["id"] for b in books}
    for book_id in args.redo:
        if book_id not in known_ids:
            print(f"There is no book with id {book_id}.")
            return

    if args.redo:
        todo = [b for b in books if b["id"] in args.redo]
    else:
        todo = [b for b in books if str(b["id"]) not in covers]
    print(f"{len(books)} books, {len(todo)} to look up.\n")

    missing = []
    for i, book in enumerate(todo, 1):
        try:
            url = find_cover(book["title"], book["author"])
        except Exception as error:  # network hiccup: skip, it'll be retried next run
            print(f"  ! {book['title']}: {error}")
            continue
        key = str(book["id"])
        if url:
            if covers.get(key) != url:
                colours.pop(key, None)  # a new cover needs a new colour (fetch_colors.py)
            covers[key] = url
            print(f"  [{i}/{len(todo)}] {book['title']}: {url}")
        else:
            missing.append(book["title"])
            print(f"  [{i}/{len(todo)}] {book['title']}: no cover found")
        save_json("covers.json", covers)  # save as we go, so nothing is lost if it stops
        save_json("colors.json", colours)
        time.sleep(0.5)                   # be polite to Open Library

    site_data = DATA.parent / "docs" / "data"
    site_data.mkdir(parents=True, exist_ok=True)
    for name in ["covers.json", "colors.json"]:
        shutil.copy(DATA / name, site_data / name)

    print(f"\nDone. {len(covers)} covers saved. Next: python scripts/fetch_colors.py")
    if missing:
        print("No cover found for:", ", ".join(missing))


if __name__ == "__main__":
    main()
