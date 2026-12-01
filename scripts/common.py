"""
common.py - small helpers shared by the other scripts.
"""

import csv
import json
import re
from pathlib import Path

DATA = Path(__file__).parent.parent / "data"


def make_slug(text):
    """'Harry Potter and the Philosopher's Stone' -> 'harry_potter_and_the_philosophers_stone'"""
    text = text.lower().replace("'", "").replace("’", "").replace("&", "and")
    text = re.sub(r"[^a-z0-9]+", "_", text)  # anything that isn't a letter or digit becomes _
    return text.strip("_")


def book_slug(title, author):
    """The readable identity of a book: title + author."""
    return make_slug(title) + "__" + make_slug(author)


def load_json(name, default=None):
    path = DATA / name
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(name, content):
    (DATA / name).write_text(json.dumps(content, indent=2, ensure_ascii=False), encoding="utf-8")


def load_catalog():
    """Reads data/books.csv, the master list of every book that should be in the site.
    Returns a dict: slug -> row (title, author, series, series_number, form)."""
    with open(DATA / "books.csv", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    return {book_slug(r["title"], r["author"]): r for r in rows}


def parse_position(text):
    """'3' -> 3, '1.5' -> 1.5, '' -> None"""
    if not text:
        return None
    number = float(text)
    return int(number) if number.is_integer() else number
