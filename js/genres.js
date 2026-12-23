// genres.js - walking the genre tree: parents, sub-genres and the books in a genre.

const byName = (a, b) => a.name.localeCompare(b.name);

// is `tag` this genre or one of its sub-genres (at any depth)?
export function isUnder(db, tag, id) {
  for (let g = tag; g; g = db.genreById[g]?.parent) if (g === id) return true;
  return false;
}

// root first: [Literary & realist fiction, Campus & academic fiction] for dark academia
export function ancestors(db, id) {
  const chain = [];
  for (let g = db.genreById[id].parent; g; g = db.genreById[g].parent) chain.unshift(db.genreById[g]);
  return chain;
}

// direct sub-genres, A-Z
export function children(db, id) {
  return db.genres.nodes.filter(n => n.parent === id).sort(byName);
}

// the top-level genres, split into fiction and nonfiction (genres.json: nonfiction_groups), each A-Z;
// shared ones (genres.json: shared_groups, e.g. War) appear on both sides
export function groups(db) {
  const nonfiction = new Set(db.genres.nonfiction_groups || []), shared = new Set(db.genres.shared_groups || []);
  const roots = db.genres.nodes.filter(n => n.parent === null).sort(byName);
  return {
    fiction: roots.filter(n => !nonfiction.has(n.id) || shared.has(n.id)),
    nonfiction: roots.filter(n => nonfiction.has(n.id) || shared.has(n.id)),
  };
}

// the book chosen to stand for a main genre (genres.json: group_books, by book slug)
export function groupBook(db, id) {
  const slug = (db.genres.group_books || {})[id];
  return slug ? db.books.find(b => b.slug === slug) || null : null;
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

// how many books have each genre (or one of its sub-genres) as a genre, for all genres in one pass:
// the Genres page needs every count, and booksIn once per genre gets slow as the catalogue grows
export function mainCounts(db) {
  const counts = {};
  for (const book of db.books) {
    const ids = new Set();
    for (const tag of book.primary) for (let g = tag; g; g = db.genreById[g]?.parent) ids.add(g);
    for (const id of ids) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

// "Comedy is writing meant to amuse. Its forms..." -> "Comedy is writing meant to amuse."
export function firstSentence(text) {
  const match = String(text || "").match(/^.*?[.!?](?=\s|$)/);
  return match ? match[0] : String(text || "");
}
