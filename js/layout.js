// layout.js - the header every page shares: logo, navigation, site search, phone menu.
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

// The logo: the open book (same drawing as favicon.svg) and the name as outlines, so both look the same on every
// device. Letters from Gelasio Bold (SIL Open Font Licence); the dot of the i is a diamond, in --logo-dot.
const LOGO = `<svg class="logo-mark" aria-hidden="true" viewBox="0 0 64 64"><path d="M2 14L32 19L62 14V55L32 60L2 55Z" fill="#2e5a44"/><path d="M6 9Q20 7 31 13V53Q20 47 6 49Z" fill="#e4dfd1"/><path d="M33 13Q44 7 58 9V49Q44 47 33 53Z" fill="#e4dfd1"/><path d="M11 17Q20 16 26 19" stroke="#7d8a7c" stroke-width="3" fill="none"/><path d="M11 25Q20 24 26 27" stroke="#7d8a7c" stroke-width="3" fill="none"/><path d="M11 33Q20 32 26 35" stroke="#7d8a7c" stroke-width="3" fill="none"/><path d="M11 41Q20 40 26 43" stroke="#7d8a7c" stroke-width="3" fill="none"/><g transform="translate(27.5 10.5) scale(0.56)"><path d="M32 3.5l7.5 7.5-7.5 7.5-7.5-7.5z" fill="#a3392a"/><path d="M20 31L29.5 22.5L38.5 31V46L44 51L34.5 59.5L25.5 51V36Z" fill="#12201a"/></g></svg><svg class="logo-word" aria-hidden="true" viewBox="0 -320 1842 338"><path transform="translate(0 0) scale(1 -1)" d="M19 0Q16 0 14 3Q13 5 13 7Q13 13 19 14Q25 15 33 17Q40 19 40 24L40 140Q40 151 35 155Q30 159 24 159Q18 160 13 161Q11 162 10 164Q9 165 9 169Q9 171 10 173Q11 176 13 177Q39 178 59 178Q80 179 91 179Q92 179 94 178Q96 176 96 172V30Q96 23 100 20Q104 17 109 15Q114 15 118 14Q122 14 124 13Q125 11 125 7Q125 5 123 3Q122 0 119 0Z"/><path transform="translate(126 0) scale(1 -1)" d="M19 0Q16 0 14 3Q13 5 13 7Q13 13 19 14Q25 15 32 17Q38 20 38 25V140Q38 151 33 155Q28 159 22 159Q15 160 11 161Q9 162 8 164Q7 165 7 169Q7 171 8 173Q9 176 11 177Q36 178 56 178Q76 179 87 179Q88 179 90 178Q92 176 92 172V152Q96 156 107 163Q117 170 133 176Q148 182 164 182Q179 182 192 178Q205 174 213 162Q221 151 221 129V31Q221 23 225 19Q229 16 235 15Q240 15 244 14Q247 14 249 13Q250 11 250 7Q250 5 249 3Q247 0 244 0H148Q145 0 143 3Q142 5 142 7Q142 10 143 12Q143 14 147 14Q153 15 159 18Q164 20 164 25V128Q164 132 163 139Q163 145 158 150Q154 155 143 155Q133 155 124 151Q114 147 106 142Q98 137 94 132V31Q94 20 100 17Q106 15 113 14Q117 14 118 13Q119 11 119 7Q119 5 118 3Q116 0 113 0Z"/><path transform="translate(376 0) scale(1 -1)" d="M115 -5Q62 -5 37 20Q13 46 13 88Q13 117 25 138Q39 159 62 171Q85 182 115 182Q143 182 160 173Q177 165 185 147Q186 143 187 141Q187 139 187 136Q187 126 183 120Q178 114 172 112Q166 109 162 109Q155 109 150 113Q145 116 143 120L125 164Q123 165 121 166Q118 167 115 167Q98 167 86 149Q75 131 75 88Q75 64 81 49Q88 34 98 26Q109 19 120 19Q134 19 147 24Q160 28 168 37Q168 38 170 39Q170 40 172 40L180 36Q182 36 182 34Q182 33 182 33Q181 32 181 31Q172 15 154 5Q136 -5 115 -5Z"/><path transform="translate(568 0) scale(1 -1)" d="M95 -5Q78 -5 64 -1Q50 3 42 15Q34 26 34 48V147Q34 155 31 158Q28 162 24 163Q19 164 15 164Q11 165 10 166Q8 167 8 171Q8 173 10 176Q11 178 14 178H85Q91 178 91 172V65Q91 52 93 43Q95 34 99 28Q104 23 111 23Q127 23 137 28Q148 33 157 43V147Q157 155 153 158Q149 162 143 163Q137 164 131 164Q128 165 126 166Q125 167 125 171Q125 173 126 176Q128 178 131 178H207Q214 178 214 172V40Q214 27 216 24Q219 21 222 21Q224 21 227 22Q229 22 231 23Q234 24 236 19Q238 14 238 10Q238 7 237 7Q233 4 221 0Q208 -4 185 -4Q174 -4 168 1Q163 7 161 14Q160 21 160 26Q154 18 144 11Q134 4 121 0Q108 -5 95 -5Z"/><path transform="translate(813 0) scale(1 -1)" d="M19 0Q16 0 14 3Q13 5 13 7Q13 13 19 14Q25 15 32 17Q38 20 38 25V140Q38 151 33 155Q28 159 22 159Q15 160 11 161Q9 162 8 164Q7 165 7 169Q7 171 8 173Q9 176 11 177Q36 178 56 178Q76 179 87 179Q88 179 90 178Q92 176 92 172V152Q96 156 107 163Q117 170 133 176Q148 182 164 182Q179 182 192 178Q205 174 213 162Q221 151 221 129V31Q221 23 225 19Q229 16 235 15Q240 15 244 14Q247 14 249 13Q250 11 250 7Q250 5 249 3Q247 0 244 0H148Q145 0 143 3Q142 5 142 7Q142 10 143 12Q143 14 147 14Q153 15 159 18Q164 20 164 25V128Q164 132 163 139Q163 145 158 150Q154 155 143 155Q133 155 124 151Q114 147 106 142Q98 137 94 132V31Q94 20 100 17Q106 15 113 14Q117 14 118 13Q119 11 119 7Q119 5 118 3Q116 0 113 0Z"/><path transform="translate(1063 0) scale(1 -1)" d="M17 43Q17 61 28 73Q39 85 56 92Q73 98 93 102Q113 106 131 107V137Q131 149 128 154Q124 161 118 163Q112 165 104 165Q95 165 91 164Q87 163 85 162L56 114Q43 114 34 121Q26 128 26 139Q26 151 34 159Q43 167 56 172Q70 177 84 180Q99 182 112 182Q132 182 147 178Q162 175 171 168Q181 161 185 152Q190 143 190 132V36Q190 29 192 24Q194 19 196 19Q199 19 204 20Q210 21 211 21Q214 21 215 18Q216 14 216 11Q216 9 215 8Q212 6 198 1Q183 -4 161 -4Q145 -4 139 0Q134 5 134 20V22Q122 8 106 2Q90 -4 71 -4Q60 -4 48 0Q35 5 26 16Q17 26 17 43ZM78 45Q78 36 84 29Q90 22 102 22Q113 22 120 26Q128 31 131 35V93Q119 91 107 87Q95 83 87 74Q78 64 78 45Z"/><path transform="translate(1279 0) scale(1 -1)" d="M33 -6Q29 -6 28 -3Q27 1 27 4V239Q27 250 22 254Q17 258 11 259Q4 259 0 260Q-2 261 -3 263Q-4 264 -4 268Q-4 270 -3 273Q-2 275 0 275Q5 276 16 276Q26 277 38 277Q50 278 61 278Q72 278 78 278Q81 278 82 275Q83 271 82 270V182L81 157Q87 166 97 171Q107 177 119 179Q130 182 140 182Q170 182 188 169Q205 156 213 134Q221 113 221 89Q221 64 211 43Q201 22 180 8Q160 -5 129 -5Q119 -5 106 -4Q94 -4 81 -1Q68 2 57 7Q48 2 45 -1Q41 -4 40 -5Q38 -6 33 -6ZM112 14Q130 14 141 23Q152 32 156 48Q160 65 160 89Q160 109 156 124Q152 139 142 148Q132 156 115 156Q106 156 97 152Q87 148 82 139V29Q84 27 89 23Q94 19 100 17Q106 14 112 14Z"/><path transform="translate(1513 0) scale(1 -1)" d="M15 0Q11 0 10 3Q8 5 8 7Q8 13 14 14Q21 15 28 17Q35 19 35 24L35 238Q35 250 30 254Q24 258 17 258Q10 259 5 260Q3 261 2 263Q1 264 1 268Q1 270 2 273Q3 275 5 275Q30 277 52 278Q74 278 85 278Q86 278 88 277Q90 275 90 271V30Q90 23 94 20Q98 17 103 15Q108 15 112 14Q116 14 117 13Q119 11 119 7Q119 5 117 3Q115 0 112 0Z"/><path transform="translate(1635 0) scale(1 -1)" d="M115 -5Q62 -5 37 20Q12 45 12 90Q12 120 26 141Q40 161 63 172Q86 182 112 182Q140 182 158 175Q175 167 184 154Q193 140 196 121Q198 115 198 107Q198 99 198 91L73 91Q73 64 82 48Q91 32 103 25Q116 19 129 19Q145 19 156 23Q168 27 176 37Q177 38 178 39Q179 40 181 40L189 36Q191 36 191 34Q191 33 190 33Q190 32 190 31Q180 15 162 5Q144 -5 115 -5ZM74 108H138Q138 139 132 153Q126 167 112 167Q103 167 95 161Q87 155 81 142Q76 129 74 108Z"/><path class="logo-dot" d="M68 -297L113 -252L68 -208L23 -252Z"/></svg>`;

export function renderHeader() {
  const slot = document.getElementById("header");
  const current = slot.dataset.page;
  // the phone menu ("item") shows an icon before each label
  const links = cls => PAGES.map(([href, label, key]) =>
    `<a class="${cls}" href="${href}"${key === current ? ' aria-current="page"' : ""}>${cls === "item" ? icon(key) : ""}${label}</a>`).join("");

  slot.outerHTML = `
    <header class="top">
      <div class="page top-row">
        <a class="wordmark" href="index.html" aria-label="incunable">${LOGO}</a>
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
      <div class="drawer-head"><a class="wordmark" href="index.html" aria-label="incunable">${LOGO}</a><button id="menu-close" aria-label="Close menu">×</button></div>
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
    const tour = event.target.closest("[data-tour-start]");
    if (tour) import("./tour.js").then(m => m.startTour(tour.dataset.tourStart === "full"));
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
