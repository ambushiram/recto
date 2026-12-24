// data.js - loads the JSON files once and prepares them for the engine.

import { prepare } from "./engine.js";
import { slugify } from "./ui.js";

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

async function getJson(name, optional = false) {
  const response = await fetch(dataUrl(name));
  if (response.ok) return response.json();
  if (optional) return null;
  throw new Error(`Could not load data/${name}`);
}

async function load() {
  const [packed, genres, series, covers, lists, featured, labels] = await Promise.all([
    getJson("books.json"), getJson("genres.json"), getJson("series.json"),
    ...["covers.json", "lists.json", "featured.json", "content_labels.json"].map(name => getJson(name, true)),
  ]);
  const books = unpackBooks(packed);
  const explicit = new Set(labels?.explicit || []);   // book ids labelled "Explicit sex"
  const minors = new Set(labels?.minors || []);       // book ids with the note about minors (book page only, never a filter)
  for (const book of books) {
    book.cover = coverAddress(book.id, covers?.[book.id]);
    book.explicit = explicit.has(book.id);
    book.minors = minors.has(book.id);
  }
  books.sort((a, b) => a.title.localeCompare(b.title));
  const db = prepare(books, genres, series);
  db.genres = genres;

  // lists, front-page picks and a few pages refer to books by slug (made from title and author, the
  // same way as common.py book_slug); looked up on first use. Any that aren't in the catalogue are dropped.
  onFirstUse(db, "bySlug", () => Object.fromEntries(books.map(b => [`${slugify(b.title)}__${slugify(b.author)}`, b])));
  onFirstUse(db, "lists", () => (lists || []).map(l => ({ ...l, books: l.books.map(s => db.bySlug[s]).filter(Boolean) })));
  onFirstUse(db, "listById", () => Object.fromEntries(db.lists.map(l => [l.id, l])));
  onFirstUse(db, "featured", () => (featured || []).map(f => ({ ...f, book: db.bySlug[f.book] })).filter(f => f.book));
  return db;
}

function onFirstUse(object, name, make) {
  Object.defineProperty(object, name, { configurable: true, enumerable: true, get() {
    const value = make();
    Object.defineProperty(object, name, { value, enumerable: true });
    return value;
  } });
}

// books.json comes as columns, which download much faster than a list of books (scripts/common.py site_books):
// { id: [...], title: [...], metrics: { tone: [...] } } -> [{ id, title, metrics: { tone } }]
export function unpackBooks({ metrics, ...columns }) {
  const fields = Object.entries(columns), scores = Object.entries(metrics);
  return columns.id.map((_, i) => {
    const book = { metrics: {} };
    for (const [key, values] of fields) book[key] = values[i];
    for (const [key, values] of scores) book.metrics[key] = values[i];
    return book;
  });
}

// covers.json has just the fingerprint of a cover kept on incunable, or a full address elsewhere
const coverAddress = (id, value) => !value ? null : value.includes("/") ? value : `covers/${id}.webp?v=${value}`;

// Files only some pages need, so the others don't wait for them: await loadExtra(db, "colors") in the page
// (stamp.py finds that line and has the browser fetch the file early).
const EXTRAS = {
  colors: (db, colors) => { for (const book of db.books) book.color = colors[book.id] || null; },   // most noticeable cover colour, if known
  // short descriptions (from scripts/describe.py), keyed by genre id and series slug
  genre_descriptions: (db, texts) => { for (const node of db.genres.nodes) node.description = texts[node.id]?.text || ""; },
  series_descriptions: (db, texts) => { for (const s of db.series) s.description = texts[s.slug]?.text || ""; },
};
export async function loadExtra(db, name) {
  EXTRAS[name](db, await getJson(`${name}.json`, true) || {});
}

// reads ?id=12 or ?books=1,2,3 from the address bar
export function param(name) {
  return new URLSearchParams(location.search).get(name);
}
