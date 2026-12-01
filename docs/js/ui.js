// ui.js - small building blocks shared by all pages.

// Safe way to put text into HTML (stops titles with < or & from breaking the page)
export function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function bookUrl(book) {
  return `book.html?id=${book.id}`;
}

export function seriesUrl(series) {
  return `series.html?id=${series.id}`;
}

// Cover image, or a plain block with the title when there's no cover yet
export function cover(book, size = "m") {
  if (book.cover) {
    return `<img class="cover cover-${size}" src="${esc(book.cover)}" alt="" loading="lazy">`;
  }
  return `<div class="cover cover-${size} cover-empty"><span>${esc(book.title)}</span></div>`;
}

export function termList(terms) {
  if (!terms || !terms.length) return "";
  return `<ul class="terms">${terms.map(t => `<li>${esc(t)}</li>`).join("")}</ul>`;
}

// One book as a row: cover, title, author, year, optional terms
export function bookRow(book, terms = null) {
  return `
    <a class="book-row" href="${bookUrl(book)}">
      ${cover(book, "s")}
      <div class="book-row-text">
        <div class="book-title">${esc(book.title)}</div>
        <div class="book-meta">${esc(book.author)} · ${formatYear(book.year)}</div>
        ${termList(terms)}
      </div>
    </a>`;
}

export function formatYear(year) {
  if (year == null) return "";
  return year < 0 ? `${-year} BCE` : String(year);
}

export function formatForm(form) {
  return form.replace(/_/g, " ");
}

export function showError(container, error) {
  container.innerHTML = `<p class="notice">Something went wrong: ${esc(error.message)}</p>`;
  console.error(error);
}
