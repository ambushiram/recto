// layout.js - the header every page shares: wordmark, navigation, site search, phone menu.
// Each page has <div id="header" data-page="..."></div>; this fills it in.

import { loadData } from "./data.js";
import { esc, slugify, bookUrl, seriesUrl, authorUrl } from "./ui.js";

const PAGES = [
  ["index.html", "Home", "home"],
  ["start.html", "Start here", "start"],
  ["browse.html", "Browse", "browse"],
  ["genres.html", "Genres", "genres"],
  ["recommend.html", "Recommend", "recommend"],
  ["lists.html", "Lists", "lists"],
  ["series-all.html", "Series", "series"],
  ["roadmap.html", "Roadmap", "roadmap"],
  ["about.html", "About", "about"],
];

export function renderHeader() {
  const slot = document.getElementById("header");
  const current = slot.dataset.page;
  const links = cls => PAGES.map(([href, label, key]) =>
    `<a class="${cls}" href="${href}"${key === current ? ' aria-current="page"' : ""}>${label}</a>`).join("");

  slot.outerHTML = `
    <header class="top">
      <div class="page top-row">
        <a class="wordmark" href="index.html">recto</a>
        <nav class="nav" aria-label="Main">${links("")}</nav>
        <button class="menu-btn" id="menu-open" aria-expanded="false" aria-controls="drawer"><span aria-hidden="true"></span>Menu</button>
        <div class="search-wrap">
          <input class="search" id="site-search" type="search" placeholder="Search books, authors, series" aria-label="Search books, authors, series" autocomplete="off">
          <div class="dropdown" id="search-results" hidden></div>
        </div>
        <a class="account-link" id="account-link" href="account.html">Sign in</a>
      </div>
    </header>
    <div class="scrim" id="scrim" hidden></div>
    <nav class="drawer" id="drawer" aria-label="Menu" hidden>
      <div class="drawer-head"><a class="wordmark" href="index.html">recto</a><button id="menu-close" aria-label="Close menu">×</button></div>
      ${links("item")}
      <a class="item" id="account-link-menu" href="account.html">Sign in</a>
    </nav>`;

  setUpMenu();
  setUpSearch();
  setUpAccount();
}

// "Sign in" becomes the reader's username once they're signed in. Loaded separately, so the
// rest of the site keeps working even if the account service can't be reached.
async function setUpAccount() {
  try {
    const { myProfile } = await import("./auth.js");
    const me = await myProfile();
    if (!me) return;
    for (const id of ["account-link", "account-link-menu"]) {
      const a = document.getElementById(id);
      a.textContent = me.username;
      a.href = `profile.html?u=${encodeURIComponent(me.username)}`;
    }
  } catch (error) {
    console.warn("Account service not reachable:", error);
  }
}

function setUpMenu() {
  const drawer = document.getElementById("drawer");
  const scrim = document.getElementById("scrim");
  const opener = document.getElementById("menu-open");
  const set = open => {
    drawer.hidden = scrim.hidden = !open;
    opener.setAttribute("aria-expanded", String(open));
  };
  opener.addEventListener("click", () => set(true));
  document.getElementById("menu-close").addEventListener("click", () => set(false));
  scrim.addEventListener("click", () => set(false));
  document.addEventListener("keydown", e => { if (e.key === "Escape") set(false); });
}

// Site search: books, authors and series in one dropdown
function setUpSearch() {
  const input = document.getElementById("site-search");
  const box = document.getElementById("search-results");
  let db = null;
  loadData().then(d => { db = d; }).catch(() => {});

  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    if (!db || q.length < 2) { box.hidden = true; return; }

    const books = db.books.filter(b => b.title.toLowerCase().includes(q)).slice(0, 6);
    const authors = [...new Set(db.books.map(b => b.author))]
      .filter(a => a.toLowerCase().includes(q)).slice(0, 4);
    const series = db.series.filter(s => s.name.toLowerCase().includes(q)).slice(0, 4);

    let html = "";
    if (books.length) html += `<div class="dd-label">Books</div>` + books.map(b =>
      `<a href="${bookUrl(b)}">${esc(b.title)} <span class="sub">${esc(b.author)}</span></a>`).join("");
    if (authors.length) html += `<div class="dd-label">Authors</div>` + authors.map(a =>
      `<a href="${authorUrl(a)}">${esc(a)}</a>`).join("");
    if (series.length) html += `<div class="dd-label">Series</div>` + series.map(s =>
      `<a href="${seriesUrl(s)}">${esc(s.name)} <span class="sub">${s.volumes.length} ${s.volumes.length === 1 ? "volume" : "volumes"}</span></a>`).join("");
    box.innerHTML = html || `<div class="dd-label">Nothing found</div>`;
    box.hidden = false;
  });

  input.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const first = box.querySelector("a");
      if (first) location.href = first.getAttribute("href");
    }
    if (e.key === "Escape") box.hidden = true;
  });
  document.addEventListener("click", e => {
    if (!e.target.closest(".search-wrap")) box.hidden = true;
  });
}

export { slugify };
