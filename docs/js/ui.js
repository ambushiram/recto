// ui.js - small building blocks shared by all pages.

// Safe way to put text into HTML (stops titles with < or & from breaking the page)
export function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Same rule as make_slug in scripts/common.py
export function slugify(text) {
  return String(text).toLowerCase().replace(/['’]/g, "").replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
}

export const bookUrl = book => `book.html?id=${book.id}`;
export const seriesUrl = series => `series.html?id=${series.id}`;
export const authorUrl = name => `author.html?name=${encodeURIComponent(slugify(name))}`;
export const genreUrl = id => `browse.html?genre=${encodeURIComponent(id)}`;

// Cover image, or a plain block with the title when there's no cover
export function cover(book) {
  if (book.cover) return `<img class="cover" src="${esc(book.cover)}" alt="" loading="lazy">`;
  return `<span class="cover cover-empty">${esc(book.title)}</span>`;
}

export function formatYear(year) {
  if (year == null) return "";
  return year < 0 ? `${-year} BCE` : String(year);
}

export function formatForm(form) {
  const text = String(form).replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "Dark academia, psychological fiction": genres as plain text
export function plainList(items) {
  return items.map((s, i) => (i ? s.toLowerCase() : s)).join(", ");
}

// One book as a row: cover, title, author and year, then an optional line of shared terms
export function bookRow(book, terms = null, extra = "") {
  return `
    <a class="row" href="${bookUrl(book)}">
      ${cover(book)}
      <div>
        <span class="t">${esc(book.title)}</span> <span class="muted">${esc(book.author)}, ${formatYear(book.year)}</span>
        ${terms && terms.length ? `<div class="why">${esc(plainList(terms))}</div>` : ""}
        ${extra}
      </div>
    </a>`;
}

// One book as a cover with title and author underneath (strips and grids)
export function bookTile(book, terms = null) {
  return `
    <a href="${bookUrl(book)}">
      ${cover(book)}
      <span class="t">${esc(book.title)}</span>
      <span class="s">${esc(book.author)}</span>
      ${terms && terms.length ? `<span class="s">${esc(plainList(terms.slice(0, 2)))}</span>` : ""}
    </a>`;
}

export function showError(container, error) {
  container.innerHTML = `<p class="notice">Something went wrong: ${esc(error.message)}</p>`;
  console.error(error);
}
