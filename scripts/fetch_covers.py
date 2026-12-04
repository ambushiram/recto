"""
fetch_covers.py - finds a cover image for every scored book on Open Library.

Run from the project folder:   python scripts/fetch_covers.py

Saves data/covers.json as { book id: image url } and copies it to docs/data/.
Books that already have a cover are skipped, so it's safe to run again after
scoring more books. To fix a wrong cover, edit its url in data/covers.json by hand
(find the right one on openlibrary.org) - the script never overwrites existing entries.
"""

import json
import shutil
import time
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

SEARCH = "https://openlibrary.org/search.json?"
COVER = "https://covers.openlibrary.org/b/id/{}-L.jpg"
HEADERS = {"User-Agent": "recto student project (book recommendation demo)"}


def search(params):
    request = urllib.request.Request(SEARCH + urllib.parse.urlencode(params), headers=HEADERS)
    with urllib.request.urlopen(request, timeout=20) as response:
        results = json.load(response).get("docs", [])
    for doc in results:  # first search result that actually has a cover
        if doc.get("cover_i"):
            return COVER.format(doc["cover_i"])
    return None


def find_cover(title, author):
    """Tries stricter searches first, then looser ones. Open Library often spells
    authors differently (e.g. 'Lev Tolstoy') or lists shorter titles."""
    short_title = title.split(":")[0]           # 'Sapiens: A Brief History...' -> 'Sapiens'
    last_name = author.split()[-1]              # 'Leo Tolstoy' -> 'Tolstoy'
    attempts = [
        {"title": title, "author": author},
        {"title": short_title, "author": last_name},
        {"q": f"{short_title} {last_name}"},
        {"title": short_title},
    ]
    for params in attempts:
        url = search({**params, "limit": 5, "fields": "cover_i"})
        if url:
            return url
        time.sleep(0.3)
    return None


def main():
    books = load_json("books.json")
    covers = load_json("covers.json", default={})
    todo = [b for b in books if str(b["id"]) not in covers]
    print(f"{len(books)} books, {len(todo)} without a cover yet.\n")

    missing = []
    for i, book in enumerate(todo, 1):
        try:
            url = find_cover(book["title"], book["author"])
        except Exception as error:  # network hiccup: skip, it'll be retried next run
            print(f"  ! {book['title']}: {error}")
            continue
        if url:
            covers[str(book["id"])] = url
            print(f"  [{i}/{len(todo)}] {book['title']}")
        else:
            missing.append(book["title"])
            print(f"  [{i}/{len(todo)}] {book['title']}: no cover found")
        save_json("covers.json", covers)  # save as we go, so nothing is lost if it stops
        time.sleep(0.5)                   # be polite to Open Library

    site_data = DATA.parent / "docs" / "data"
    site_data.mkdir(parents=True, exist_ok=True)
    shutil.copy(DATA / "covers.json", site_data / "covers.json")

    print(f"\nDone. {len(covers)} covers saved.")
    if missing:
        print("No cover found for:", ", ".join(missing))


if __name__ == "__main__":
    main()