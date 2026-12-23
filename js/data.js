// data.js - loads the JSON files once and prepares them for the engine.

import { prepare } from "./engine.js";

// data/x.json with its fingerprint (?v=...) from the page's import map (see scripts/stamp.py),
// so browsers fetch a fresh copy after a push. Without a map it's just data/x.json.
export function dataUrl(name) {
  try { return import.meta.resolve(`../data/${name}`); } catch { return `data/${name}`; }
}

let loading = null;   // the load in progress (or done), shared by everything on the page

// The header's search and the page itself both ask for the data at the same moment;
// keeping the promise (not the finished result) means the files are fetched and prepared once.
export function loadData() {
  if (!loading) loading = load().catch(error => { loading = null; throw error; });  // a failed load can be retried
  return loading;
}

async function load() {
  const get = async name => {
    const response = await fetch(dataUrl(name));
    if (!response.ok) {
      if (["covers.json", "colors.json", "genre_descriptions.json", "series_descriptions.json", "content_labels.json"].includes(name)) return {};  // optional files
      if (name === "lists.json" || name === "featured.json") return [];
      throw new Error(`Could not load data/${name}`);
    }
    return response.json();
  };
  const [books, genres, series, covers, lists, featured, colors, genreTexts, seriesTexts, labels] = await Promise.all(
    ["books.json", "genres.json", "series.json", "covers.json", "lists.json", "featured.json", "colors.json",
     "genre_descriptions.json", "series_descriptions.json", "content_labels.json"].map(get)
  );
  const explicit = new Set(labels.explicit || []);   // book ids labelled "Explicit sex"
  const minors = new Set(labels.minors || []);       // book ids with the note about minors (book page only, never a filter)
  // short descriptions (from scripts/describe.py), keyed by genre id and series slug
  for (const node of genres.nodes) node.description = genreTexts[node.id]?.text || "";
  for (const s of series) s.description = seriesTexts[s.slug]?.text || "";
  for (const book of books) {
    book.cover = covers[book.id] || null;
    book.color = colors[book.id] || null;   // most noticeable cover colour, if known
    book.explicit = explicit.has(book.id);
    book.minors = minors.has(book.id);
  }
  books.sort((a, b) => a.title.localeCompare(b.title));
  const cached = prepare(books, genres, series);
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
