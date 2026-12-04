"""
describe.py - writes short descriptions for genres and series through the Claude API,
one item per request, following data/description-guide.md.

Run from the project folder:
  python scripts/describe.py genres --limit 5      # try a few first
  python scripts/describe.py genres                # all genres that don't have one yet
  python scripts/describe.py series                # same for series
  python scripts/describe.py series --redo middle_earth dune   # rewrite only these
  python scripts/describe.py genres --dry-run      # what would be written, no API calls

Results go to data/genre_descriptions.json and data/series_descriptions.json:
  { "dark_academia": {"name": "Dark academia", "text": "..."}, ... }
Edit the texts there by hand if you like; the script never overwrites an existing one
unless you name it with --redo. Then run python scripts/validate.py to copy them to the site.

Every text is checked (length, banned words, other site names); a text that fails is sent back
with the problems listed, up to 3 tries. Changing the house style = edit description-guide.md.
"""

import argparse
import re

from claude_api import DEFAULT_MODEL, Claude, EmptyAnswer, run_jobs
from common import DATA, load_json, save_json

TRIES = 3
WORDS = (25, 80)  # the guide asks for 30-70; a little slack before it counts as a problem
BANNED = [
    "masterpiece", "beloved", "iconic", "gripping", "must-read", "must read", "timeless",
    "unforgettable", "captivating", "spellbinding", "page-turner", "tour de force",
    "not just", "not merely", "more than just", "readers will", "you ", "your ",
    "goodreads", "rate your music", "rateyourmusic", "letterboxd", "storygraph",
]
OUTPUT = {"genres": "genre_descriptions.json", "series": "series_descriptions.json"}


# ---------- what each request tells Claude about the item ----------

def genre_items():
    genres = load_json("genres.json")
    nodes = {n["id"]: n for n in genres["nodes"]}
    books = load_json("books.json", default=[])

    def path(gid):
        names = []
        while gid is not None:
            names.insert(0, nodes[gid]["name"])
            gid = nodes[gid]["parent"]
        return " > ".join(names)

    def under(gid, tag):  # is tag this genre or one of its sub-genres?
        while tag is not None:
            if tag == gid:
                return True
            tag = nodes.get(tag, {}).get("parent")
        return False

    items = []
    for gid, node in nodes.items():
        children = [n["name"] for n in nodes.values() if n["parent"] == gid]
        linked = [nodes[b if a == gid else a]["name"] for a, b in genres["links"] if gid in (a, b)]
        tagged = [b for b in books if any(under(gid, t) for t in b["primary"])]
        lines = [f"Genre: {node['name']}", f"Place in the genre tree: {path(gid)}"]
        if node["parent"] is None:
            lines.append("This is a top-level category.")
        if children:
            lines.append("Sub-genres: " + ", ".join(children))
        if linked:
            lines.append("Linked across fiction/nonfiction with: " + ", ".join(linked))
        if tagged:
            examples = "; ".join(f"{b['title']} ({b['author']})" for b in tagged[:8])
            lines.append(f"Catalogue books in it (for context only, don't name them): {examples}")
        items.append({"key": gid, "name": node["name"], "prompt": "\n".join(lines)})
    return items


def series_items():
    books = {b["id"]: b for b in load_json("books.json", default=[])}
    names = {n["id"]: n["name"] for n in load_json("genres.json")["nodes"]}
    items = []
    for s in load_json("series.json", default=[]):
        vols = [books[v["book_id"]] for v in s["volumes"] if v["book_id"] in books]
        authors = sorted({b["author"] for b in vols})
        lines = [f"Series: {s['name']}", "Author: " + ", ".join(authors), "Volumes on the site:"]
        for v, b in zip(s["volumes"], vols):
            lines.append(f"  {v['position']}. {b['title']} ({b['year']}): {b['tagline']}")
        genres = sorted({names[g] for b in vols for g in b["primary"] if g in names})
        lines.append("Genres: " + ", ".join(genres))
        items.append({"key": s["slug"], "name": s["name"], "prompt": "\n".join(lines)})
    return items


# ---------- checking and asking ----------

def problems_with(text):
    found = []
    words = len(text.split())
    if not WORDS[0] <= words <= WORDS[1]:
        found.append(f"it has {words} words; write 30 to 70")
    lower = " " + text.lower() + " "
    for phrase in BANNED:
        if phrase in lower:
            found.append(f"it uses \"{phrase.strip()}\", which the house style doesn't allow")
    if re.search(r"^\s*(#|\{|\[|\")", text) or "\n\n" in text.strip():
        found.append("reply with the plain description only, one paragraph, no heading, quotes or JSON")
    return found


def describe_one(claude, guide, kind, item):
    """Returns (text or None, problems from the last try)."""
    messages = [{"role": "user", "content":
                 f"Write the description for this {'genre' if kind == 'genres' else 'series'}.\n\n"
                 + item["prompt"]}]
    problems = []
    for _ in range(TRIES):
        try:
            text = claude.ask(guide, messages)
        except EmptyAnswer as error:
            problems = [str(error)]
            continue  # ask again from scratch
        problems = problems_with(text)
        if not problems:
            return text, []
        messages += [
            {"role": "assistant", "content": text},
            {"role": "user", "content": "Please rewrite it: " + "; ".join(problems) + "."},
        ]
    return None, problems


def main():
    parser = argparse.ArgumentParser(description="Write genre or series descriptions via the Claude API.")
    parser.add_argument("kind", choices=["genres", "series"])
    parser.add_argument("--limit", type=int, help="only write this many")
    parser.add_argument("--redo", nargs="+", default=[], metavar="ID",
                        help="rewrite only these (genre ids / series slugs), even if they have a text")
    parser.add_argument("--dry-run", action="store_true", help="show what would be sent, no API calls")
    parser.add_argument("--model", default=DEFAULT_MODEL, help=f"default: {DEFAULT_MODEL}")
    parser.add_argument("--workers", type=int, default=4, help="requests at the same time (default 4)")
    args = parser.parse_args()

    items = genre_items() if args.kind == "genres" else series_items()
    known = {i["key"] for i in items}
    for key in args.redo:
        if key not in known:
            what = "genre id" if args.kind == "genres" else "series slug"
            print(f"'{key}' is not a known {what}. Example: {items[0]['key']}")
            return

    out_name = OUTPUT[args.kind]
    saved = load_json(out_name, default={})
    if args.redo:  # only the ones named
        todo = [i for i in items if i["key"] in args.redo]
    else:
        todo = [i for i in items if i["key"] not in saved]
    print(f"{len(items)} {args.kind}, {len(saved)} already described, {len(todo)} to write.")
    if args.limit:
        todo = todo[:args.limit]
    if not todo:
        print("Nothing to do.")
        return

    if args.dry_run:
        print("\nExample of what gets sent for the first one:\n")
        print(todo[0]["prompt"])
        return

    guide = (DATA / "description-guide.md").read_text(encoding="utf-8")
    claude = Claude(args.model)
    order = [i["key"] for i in items]
    written, failed = [], []

    def work(item):
        return describe_one(claude, guide, args.kind, item)

    def on_done(item, outcome):
        text, problems = outcome
        if text is None:
            failed.append(item["key"])
            print(f"\n  x {item['name']}: failed ({'; '.join(problems)})")
            return
        saved[item["key"]] = {"name": item["name"], "text": text}
        # keep the file in genre-tree / series order, and save after every item
        save_json(out_name, {k: saved[k] for k in order if k in saved})
        written.append(item["key"])
        print(f"\n  + {item['name']}\n    {text}")

    print(f"Writing {len(todo)} with {claude.model}, {args.workers} at a time. Ctrl+C stops safely.")
    finished = run_jobs(todo, work, on_done, workers=args.workers)

    print(f"\n{'Done' if finished else 'Stopped'}: {len(written)} written, {len(failed)} failed. "
          f"API use: {claude.summary()}.")
    print(f"Saved in data/{out_name}. Next: read through them, then python scripts/validate.py")
    if failed:
        print("Failed (run again to retry): " + ", ".join(failed))


if __name__ == "__main__":
    main()
