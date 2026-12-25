// genres.js - walking the genre tree: parents, sub-genres and the books in a genre.

import { lineage, parentsOf } from "./engine.js";

const byName = (a, b) => a.name.localeCompare(b.name);

// is `tag` this genre or one of its sub-genres (at any depth)?
export function isUnder(db, tag, id) {
  return lineage(db.genreById, tag).has(id);
}

// root first, by its main place: [Literary & general fiction, Campus & academic fiction] for dark academia
export function ancestors(db, id) {
  const chain = [];
  for (let g = db.genreById[id].parent; g; g = db.genreById[g].parent) chain.unshift(db.genreById[g]);
  return chain;
}

// the genres this one sits right under, A-Z: with two parents, neither comes first by rank
export const parentGenres = (db, id) => parentsOf(db.genreById[id]).map(p => db.genreById[p]).sort(byName);

// direct sub-genres, A-Z (one with two parents is listed under both)
export function children(db, id) {
  return db.genres.nodes.filter(n => parentsOf(n).includes(id)).sort(byName);
}

// every genre below this one, at any depth, each once
export function below(db, id) {
  return db.genres.nodes.filter(n => n.id !== id && isUnder(db, n.id, id));
}

// the top-level genres, split into fiction and nonfiction (genres.json: nonfiction_groups), each A-Z
export function groups(db) {
  const nonfiction = new Set(db.genres.nonfiction_groups || []);
  const roots = db.genres.nodes.filter(n => n.parent === null).sort(byName);
  return {
    fiction: roots.filter(n => !nonfiction.has(n.id)),
    nonfiction: roots.filter(n => nonfiction.has(n.id)),
  };
}

// the book chosen to stand for a main genre (genres.json: group_books, by book slug)
export function groupBook(db, id) {
  const slug = (db.genres.group_books || {})[id];
  return slug ? db.bySlug[slug] || null : null;
}

// main: the genre (or a sub-genre) is one of the book's primary genres
// minor: it only appears among the book's influences
export function booksIn(db, id) {
  const main = [], minor = [];
  for (const book of db.books) {
    if (book.primary.some(t => isUnder(db, t, id))) main.push(book);
    else if (book.influence.some(t => isUnder(db, t, id))) minor.push(book);
  }
  // books tagged with exactly this genre first, then those in its sub-genres
  const exact = b => (b.primary.includes(id) ? 0 : 1);
  main.sort((a, b) => exact(a) - exact(b) || a.title.localeCompare(b.title));
  minor.sort((a, b) => a.title.localeCompare(b.title));
  return { main, minor };
}

// a genre that was merged into another one (genres.json: moved) leads to that one, so old links still work
export const currentId = (db, id) => Object.hasOwn(db.genres.moved || {}, id) ? db.genres.moved[id] : id;

// the other half of a subject split into fiction and nonfiction (genres.json: halves), or null
export function otherHalf(db, id) {
  const pair = (db.genres.halves || []).find(h => h.includes(id));
  return pair ? db.genreById[pair.find(g => g !== id)] : null;
}

// how many books have each genre (or one of its sub-genres) as a genre, for all genres in one pass:
// the Genres page needs every count, and booksIn once per genre gets slow as the catalogue grows
export function mainCounts(db) {
  const counts = {};
  for (const book of db.books) {
    const ids = new Set();
    for (const tag of book.primary) for (const g of lineage(db.genreById, tag).keys()) ids.add(g);
    for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

// "Comedy is writing meant to amuse. Its forms..." -> "Comedy is writing meant to amuse."
export function firstSentence(text) {
  const match = String(text || "").match(/^.*?[.!?](?=\s|$)/);
  return match ? match[0] : String(text || "");
}
