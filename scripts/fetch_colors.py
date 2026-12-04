"""
fetch_colors.py - finds the most noticeable colour of every book cover.

Needs Pillow (an image library). Install once:   pip install pillow truststore
Run from the project folder:                         python scripts/fetch_colors.py

Saves data/colors.json as { book id: "#rrggbb" } and copies it to docs/data/.
Books that already have a colour are skipped, so it's safe to run again after
adding books. The book page blends this colour into the dark green background,
so it never gets too bright to read text on.
"""

import colorsys
import io
import shutil
import time
import urllib.request

from PIL import Image

# Use the computer's own trusted certificates (Windows/macOS), like the browser does.
# Fixes "CERTIFICATE_VERIFY_FAILED" when antivirus or a network inspects secure connections.
try:
    import truststore
    truststore.inject_into_ssl()
except ImportError:
    pass  # not installed: Python's own certificate list is used

from common import DATA, load_json, save_json

HEADERS = {"User-Agent": "recto student project (book recommendation demo)"}


def dominant_colour(image_bytes):
    """The colour that best represents the cover: common, but also colourful.
    Plain greys, near-black and near-white only win if there's nothing else."""
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    image.thumbnail((64, 64))
    palette = image.quantize(colors=8).convert("RGB")
    counts = palette.getcolors(64 * 64) or []

    best, best_score = (60, 60, 60), -1
    total = sum(count for count, _ in counts)
    for count, (r, g, b) in counts:
        h, l, s = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
        share = count / total
        colourfulness = s * (1 - abs(l - 0.5) * 2)      # high for saturated mid-tones
        score = share * (0.1 + colourfulness)
        if score > best_score:
            best, best_score = (r, g, b), score
    # keep the hue, but limit how light or dark it is, so text on the tinted area stays readable
    h, l, s = colorsys.rgb_to_hls(*(c / 255 for c in best))
    r, g, b = colorsys.hls_to_rgb(h, min(max(l, 0.2), 0.45), s)
    return "#{:02x}{:02x}{:02x}".format(round(r * 255), round(g * 255), round(b * 255))


def main():
    covers = load_json("covers.json", default={})
    colours = load_json("colors.json", default={})
    todo = [(book_id, url) for book_id, url in covers.items() if book_id not in colours]
    print(f"{len(covers)} covers, {len(todo)} without a colour yet.\n")

    for i, (book_id, url) in enumerate(todo, 1):
        try:
            request = urllib.request.Request(url.replace("-L.jpg", "-S.jpg"), headers=HEADERS)  # small image is enough
            with urllib.request.urlopen(request, timeout=20) as response:
                colours[book_id] = dominant_colour(response.read())
            print(f"  [{i}/{len(todo)}] book {book_id}: {colours[book_id]}")
        except Exception as error:  # network hiccup or broken image: skip, retried next run
            print(f"  ! book {book_id}: {error}")
            continue
        save_json("colors.json", colours)
        time.sleep(0.3)

    save_json("colors.json", colours)
    site_data = DATA.parent / "docs" / "data"
    site_data.mkdir(parents=True, exist_ok=True)
    shutil.copy(DATA / "colors.json", site_data / "colors.json")
    print(f"\nDone. {len(colours)} colours saved.")


if __name__ == "__main__":
    main()
