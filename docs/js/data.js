// data.js - loads the JSON files once and prepares them for the engine.

import { prepare } from "./engine.js";

let cached = null;

export async function loadData() {
  if (cached) return cached;
  const get = async name => {
    const response = await fetch(`data/${name}`);
    if (!response.ok) {
      if (["covers.json", "colors.json", "genre_descriptions.json", "series_descriptions.json"].includes(name)) return {};  // optional files
      if (name === "lists.json" || name === "featured.json") return [];
      throw new Error(`Could not load data/${name}`);
    }
    return response.json();
  };
  const [books, genres, series, covers, lists, featured, colors, genreTexts, seriesTexts] = await Promise.all(
    ["books.json", "genres.json", "series.json", "covers.json", "lists.json", "featured.json", "colors.json",
     "genre_descriptions.json", "series_descriptions.json"].map(get)
  );
  // short descriptions (from scripts/describe.py), keyed by genre id and series slug
  for (const node of genres.nodes) node.description = genreTexts[node.id]?.text || "";
  for (const s of series) s.description = seriesTexts[s.slug]?.text || "";
  for (const book of books) {
    book.cover = covers[book.id] || null;
    book.color = colors[book.id] || null;   // most noticeable cover colour, if known
  }
  books.sort((a, b) => a.title.localeCompare(b.title));
  cached = prepare(books, genres, series);
  cached.genres = genres;

  // lists and front-page picks refer to books by slug; drop any that aren't in the catalog
  const bySlug = Object.fromEntries(books.map(b => [b.slug, b]));
  cached.lists = (lists || []).map(l => ({ ...l, books: l.books.map(s => bySlug[s]).filter(Boolean) }));
  cached.listById = Object.fromEntries(cached.lists.map(l => [l.id, l]));
  cached.featured = (featured || []).map(f => ({ ...f, book: bySlug[f.book] })).filter(f => f.book);
  return cached;
}

// reads ?id=12 or ?books=1,2,3 from the address bar
export function param(name) {
  return new URLSearchParams(location.search).get(name);
}
