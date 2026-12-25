// layout.js - the header every page shares: wordmark, navigation, site search, phone menu.
// Each page has <div id="header" data-page="..."></div>; this fills it in.

import "./first-screen.js";
import { loadData } from "./data.js";
import { esc, bookUrl, seriesUrl, authorUrl, genreUrl, genreHtml, searchItems, searchGenres, matchRank, fold } from "./ui.js";
import { parentsOf } from "./engine.js";
import { startGate, showWelcome, welcomeOnce } from "./gate.js";
import { mayBeSignedIn, nameAtSignUp } from "./session.js";
import { openAhead, shown } from "./ahead.js";

const PAGES = [
  ["index.html", "Home", "home"],
  ["browse.html", "Books", "browse"],
  ["series-all.html", "Series", "series"],
  ["genres.html", "Genres", "genres"],
  ["lists.html", "Lists", "lists"],
  ["recommend.html", "Recommend", "recommend"],
  ["start.html", "New to reading", "start"],
  ["info.html", "Info", "info"],
];

// icons for the phone menu: Tabler Icons (MIT licence, tabler.io/icons), outline style, drawn in
// the text colour; kept here so nothing is loaded from another site
const ICONS = {
  home: '<path d="M5 12l-2 0l9 -9l9 9l-2 0"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7"/><path d="M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6"/>',
  start: '<path d="M5 5a5 5 0 0 1 7 0a5 5 0 0 0 7 0v9a5 5 0 0 1 -7 0a5 5 0 0 0 -7 0v-9z"/><path d="M5 21v-7"/>',
  browse: '<path d="M3 19a9 9 0 0 1 9 0a9 9 0 0 1 9 0"/><path d="M3 6a9 9 0 0 1 9 0a9 9 0 0 1 9 0"/><path d="M3 6l0 13"/><path d="M12 6l0 13"/><path d="M21 6l0 13"/>',
  series: '<path d="M5 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z"/><path d="M9 5a1 1 0 0 1 1 -1h2a1 1 0 0 1 1 1v14a1 1 0 0 1 -1 1h-2a1 1 0 0 1 -1 -1z"/><path d="M5 8h4"/><path d="M9 16h4"/><path d="M13.8 4.56l2.18 -.53c.56 -.14 1.13 .19 1.28 .73l3.7 13.42a1.02 1.02 0 0 1 -.64 1.22l-.13 .04l-2.18 .53c-.56 .14 -1.13 -.19 -1.28 -.73l-3.7 -13.42a1.02 1.02 0 0 1 .64 -1.22z"/><path d="M14 9l4 -1"/><path d="M16 16l3.92 -.98"/>',
  genres: '<path d="M10 3h4v4h-4z"/><path d="M3 17h4v4h-4z"/><path d="M17 17h4v4h-4z"/><path d="M7 17l5 -4l5 4"/><path d="M12 7l0 6"/>',
  lists: '<path d="M9 6l11 0"/><path d="M9 12l11 0"/><path d="M9 18l11 0"/><path d="M5 6l0 .01"/><path d="M5 12l0 .01"/><path d="M5 18l0 .01"/>',
  recommend: '<path d="M8 16l2 -6l6 -2l-2 6l-6 2"/><path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/>',
  suggest: '<path d="M3 12h1m8 -9v1m8 8h1m-15.4 -6.4l.7 .7m12.1 -.7l-.7 .7"/><path d="M9 16a5 5 0 1 1 6 0a3.5 3.5 0 0 0 -1 3a2 2 0 0 1 -4 0a3.5 3.5 0 0 0 -1 -3"/><path d="M9.7 17l4.6 0"/>',
  info: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M12 9h.01"/><path d="M11 12h1v4h1"/>',
  account: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0"/><path d="M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2"/>',
};
const icon = key => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${ICONS[key]}</svg>`;

// Colour themes (18 Dec 2026): green is the site's own and the default; light and black are chosen
// in the footer or the phone menu and remembered in this browser only. Each page's <head> applies a
// stored choice before the stylesheet loads (no flash of green); this keeps the switch and the
// phone's top bar (theme-color) in step.
const THEMES = [["green", "Green"], ["light", "Light"], ["black", "Black"]];
const THEME_KEY = "recto-theme";
function currentTheme() { return document.documentElement.dataset.theme || "green"; }
function themePicker() {
  // three squares filled with each theme's colour (Iram, 18 Dec 2026); the names are for screen readers and hover
  return `<span class="theme-pick" role="group" aria-label="Colours">Colours: ${THEMES.map(([id, name]) =>
    `<button type="button" class="swatch" data-theme-pick="${id}" aria-pressed="${currentTheme() === id}" aria-label="${name}" title="${name}"></button>`).join("")}</span>`;
}
export function setTheme(id) {
  if (id === "green") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = id;
  try { if (id === "green") localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, id); } catch {}
  const bar = document.querySelector('meta[name="theme-color"]');
  if (bar) bar.content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  document.querySelectorAll("[data-theme-pick]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.themePick === id)));
}

export function renderHeader() {
  const slot = document.getElementById("header");
  const current = slot.dataset.page;
  // the phone menu ("item") shows an icon before each label
  const links = cls => PAGES.map(([href, label, key]) =>
    `<a class="${cls}" href="${href}"${key === current ? ' aria-current="page"' : ""}>${cls === "item" ? icon(key) : ""}${label}</a>`).join("");

  slot.outerHTML = `
    <header class="top">
      <div class="page top-row">
        <a class="wordmark" href="index.html">incunable</a>
        <nav class="nav" aria-label="Main">${links("")}</nav>
        <button class="menu-btn" id="menu-open" aria-expanded="false" aria-controls="drawer"><span aria-hidden="true"></span>Menu</button>
        <div class="search-wrap">
          <input class="search" id="site-search" type="search" placeholder="Search books, authors, series, genres" aria-label="Search books, authors, series, genres" autocomplete="off">
          <div class="dropdown" id="search-results" hidden></div>
        </div>
        <a class="account-link" id="account-link" href="account.html">Sign in</a>
      </div>
    </header>
    <div class="scrim" id="scrim" hidden></div>
    <nav class="drawer" id="drawer" aria-label="Menu" hidden>
      <div class="drawer-head"><a class="wordmark" href="index.html">incunable</a><button id="menu-close" aria-label="Close menu">×</button></div>
      ${links("item")}
      <a class="item" href="suggest.html"${current === "suggest" ? ' aria-current="page"' : ""}>${icon("suggest")}Suggest a book</a>
      <a class="item" id="account-link-menu" href="account.html">${icon("account")}<span class="label">Sign in</span></a>
      <button type="button" class="drawer-tour plain-link" data-tour-start>Tour of the site</button>
      ${themePicker()}
    </nav>`;

  // footer with the legal pages, on every page
  document.body.insertAdjacentHTML("beforeend", `
    <footer class="site-foot"><div class="page"><a href="suggest.html">Suggest a book</a> · <a href="impressum.html">Legal notice</a> · <a href="privacy.html">Privacy</a> · <span class="tour-foot"><button type="button" class="plain-link" data-tour-start>Tour</button> · </span><span class="beta-foot" hidden><button type="button" class="plain-link" data-beta-info>Closed beta</button> · </span>${themePicker()}</div></footer>`);

  document.addEventListener("click", event => {
    const pick = event.target.closest("[data-theme-pick]");
    if (pick) setTheme(pick.dataset.themePick);
    if (event.target.closest("[data-tour-start]")) import("./tour.js").then(m => m.startTour());
    if (event.target.closest("[data-beta-info]")) showWelcome();
  });
  setUpMenu();
  setUpSearch();
  setUpAccount();
  // the closed beta (gate.js): visitors who aren't testers see a "closed beta" page instead; testers
  // get the welcome note once, then the tour offer (offered once, carried across pages)
  const gate = startGate(current);
  // a running tour carries on at once in a browser that passed the last check, without waiting for the
  // database's answer; if access turns out to be gone, the gate page hides it with the rest
  if (document.documentElement.classList.contains("gate-open")) import("./tour.js").then(m => m.resumeTour(false)).catch(() => {});
  gate.then(async state => {
    if (state !== "tester" && state !== "open") return;
    await shown();
    openAhead();
    if (state === "tester") {
      document.querySelectorAll(".beta-foot").forEach(el => { el.hidden = false; });
      if (current !== "mod") await welcomeOnce();
    }
    import("./tour.js").then(m => m.resumeTour()).catch(() => {});
  });
}

// "Sign in" becomes the reader's username once they're signed in. Loaded separately, so the
// rest of the site keeps working even if the account service can't be reached.
async function setUpAccount() {
  if (!mayBeSignedIn()) return;
  try {
    const show = name => {
      for (const id of ["account-link", "account-link-menu"]) {
        const a = document.getElementById(id), label = a.querySelector(".label") || a;
        if (label.textContent !== (name || "Sign in")) label.textContent = name || "Sign in";
        a.href = name ? `profile.html?u=${encodeURIComponent(name)}` : "account.html";
      }
    };
    show(nameAtSignUp());
    const { myProfile } = await import("./auth.js");
    show((await myProfile())?.username);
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

// Site search: books, genres, authors and series in one dropdown
function setUpSearch() {
  const input = document.getElementById("site-search");
  const box = document.getElementById("search-results");
  let db = null, names = null;
  loadData().then(d => { db = d; if (document.activeElement === input) search(); }).catch(() => {});   // something may be typed already

  function search() {
    const q = input.value.trim();
    if (!db || q.length < 2) { box.hidden = true; box.innerHTML = ""; return; }   // emptied, so Enter doesn't open an old result

    // best matches first (exact title, then starts with, then a word starts with, then anywhere)
    const books = searchItems(db.books, q, 6, b => b.title);
    // every name a book carries, each author page once: Barbara Vine leads to Ruth Rendell
    names ||= [...db.authorPages.values()].flatMap(page => [...new Set([page.name, ...page.gathers ? [] : page.names])].map(name => ({ name, page })));
    const authors = searchItems(names, q, 12, a => a.name).filter((a, i, all) => all.findIndex(x => x.page === a.page) === i).slice(0, 4);
    const series = searchItems(db.series, q, 4, s => s.name);

    const genres = searchGenres(db.genres.nodes, q, 4);

    const genreRows = genres.length ? `<div class="dd-label">Genres</div>` + genres.map(({ genre: g }) => {
      const parents = parentsOf(g).map(p => db.genreById[p].name).sort().map(name => genreHtml(name)).join(" + ");
      return `<a href="${genreUrl(g.id)}">${genreHtml(g.name)}${parents ? ` <span class="sub">in ${parents}</span>` : ""}</a>`;
    }).join("") : "";
    // a genre typed in full comes first (Enter opens the first line), unless a book has that very title
    const genreFirst = genres[0]?.exact && !(books.length && matchRank(books[0].title, fold(q)) === 0);

    let html = genreFirst ? genreRows : "";
    if (books.length) html += `<div class="dd-label">Books</div>` + books.map(b =>
      `<a href="${bookUrl(b)}">${esc(b.title)} <span class="sub">${esc(b.author)}</span></a>`).join("");
    if (!genreFirst) html += genreRows;
    if (authors.length) html += `<div class="dd-label">Authors</div>` + authors.map(a =>
      `<a href="${authorUrl(a.page.key)}">${esc(a.name)}${a.name !== a.page.name ? ` <span class="sub">${esc(a.page.name)}</span>` : ""}</a>`).join("");
    if (series.length) html += `<div class="dd-label">Series</div>` + series.map(s =>
      `<a href="${seriesUrl(s)}">${esc(s.name)} <span class="sub">${s.volumes.length} ${s.volumes.length === 1 ? "volume" : "volumes"}</span></a>`).join("");
    box.innerHTML = html || `<div class="dd-label">Nothing found</div><a href="suggest.html?title=${encodeURIComponent(q)}">Suggest "${esc(q)}" <span class="sub">as a missing book</span></a>`;
    box.hidden = false;
  }

  input.addEventListener("input", search);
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

// installable app: the service worker (docs/sw.js) keeps visited pages for offline use
// (set up once the page has loaded, so it doesn't compete with a first visit's own work)
if ("serviceWorker" in navigator) {
  const setUp = () => navigator.serviceWorker.register(new URL("../sw.js", import.meta.url)).catch(() => {});   // the site works without it
  if (document.readyState === "complete") setUp(); else addEventListener("load", setUp);
}
