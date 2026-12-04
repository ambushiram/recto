// genres.js - walking the genre tree: parents, sub-genres and the books in a genre.

// is `tag` this genre or one of its sub-genres (at any depth)?
export function isUnder(db, tag, id) {
  for (let g = tag; g; g = db.genreById[g]?.parent) if (g === id) return true;
  return false;
}

// root first: [Literary & Realist Fiction, Campus & academic fiction] for dark academia
export function ancestors(db, id) {
  const chain = [];
  for (let g = db.genreById[id].parent; g; g = db.genreById[g].parent) chain.unshift(db.genreById[g]);
  return chain;
}

export function children(db, id) {
  return db.genres.nodes.filter(n => n.parent === id);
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
  return { main, minor };
}
