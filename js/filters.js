// The filter bar shared by Books (browse.html) and Series (series-all.html), decided 17 Dec 2026:
// plain-text rows (Sort / Include / Exclude / Traits), genres counted "as a genre", "as an
// influence" or either, and traits picked on a five-step scale, one level or a span.
import { ALL_METRICS, scoreCounts } from "./engine.js";
import { esc, fold, genreHtml } from "./ui.js";
import { groups, children, ancestors, currentId, isUnder, parentGenres } from "./genres.js";

// Each trait's short name and the words at its two ends (the scale reads low → high).
export const TRAITS = {
  momentum:              { name: "Pace",        low: "slow",              high: "fast" },
  prose_density:         { name: "Prose",       low: "plain",             high: "dense" },
  structural_complexity: { name: "Structure",   low: "straightforward",   high: "complex" },
  abstraction:           { name: "Abstraction", low: "concrete",          high: "abstract" },
  interiority:           { name: "Focus",       low: "outward-looking",   high: "inward-looking" },
  tone:                  { name: "Tone",        low: "hopeful",           high: "bleak" },
  emotional_intensity:   { name: "Intensity",   low: "restrained",        high: "intense" },
  humor:                 { name: "Humour",      low: "serious",           high: "funny" },
  scope:                 { name: "Scope",       low: "intimate",          high: "wide" },
  plot_vs_character:     { name: "Drive",       low: "character-driven",  high: "plot-driven" },
  moral_ambiguity:       { name: "Morality",    low: "clear-cut",         high: "morally grey" },
  prescriptiveness:      { name: "Stance",      low: "open-ended",        high: "opinionated" },
  rigor:                 { name: "Rigour",      low: "speculative",       high: "rigorous" },
};

// ---------- trait levels: fifths of the catalogue ----------

// Four cut values that split the scores into five groups as close to a fifth each as the ties
// allow (scores are multiples of 5, so many books share a value). Exact search over the distinct
// values: least squared distance from a fifth per group.
export function fifthCuts(values) {
  const v = values.filter(x => x != null).sort((a, b) => a - b);
  const distinct = [...new Set(v)];
  const m = distinct.length, groups = Math.min(5, m), target = v.length / 5;
  if (groups < 2) return [];
  const upTo = []; let i = 0;   // upTo[j] = how many scores are <= distinct[j]
  for (let j = 0; j < m; j++) { while (i < v.length && v[i] <= distinct[j]) i++; upTo[j] = i; }
  const size = (a, b) => upTo[b] - (a ? upTo[a - 1] : 0);   // scores in distinct[a..b]
  // best[g][j]: least cost of g+1 groups covering distinct[0..j]; from[g][j]: where the last group starts
  const best = [], from = [];
  for (let g = 0; g < groups; g++) {
    best[g] = []; from[g] = [];
    for (let j = 0; j < m; j++) {
      if (g === 0) { best[0][j] = (size(0, j) - target) ** 2; continue; }
      best[g][j] = Infinity;
      for (let a = g; a <= j; a++) {
        const cost = best[g - 1][a - 1] + (size(a, j) - target) ** 2;
        if (cost < best[g][j]) { best[g][j] = cost; from[g][j] = a; }
      }
    }
  }
  const cuts = [];
  for (let g = groups - 1, j = m - 1; g > 0; g--) { const a = from[g][j]; cuts.unshift(distinct[a - 1]); j = a - 1; }
  return cuts;
}
// 0-4: how many cuts the value is above
export const levelOf = (cuts, value) => value == null ? null : cuts.filter(c => value > c).length;

// A book's level on one trait (null without a score), against all books
export function traitLevel(db, key, book) {
  const k = ALL_METRICS.indexOf(key), value = db.books.scoreOf(book, key);
  db.fifths ??= {};
  // from the counts, so that not every book's scores have to be opened
  db.fifths[key] ??= fifthCuts(scoreCounts(db.books)[k].flatMap(([v, n]) => Array(n).fill(v)));
  return levelOf(db.fifths[key], value === value ? value : null);   // NaN: no score
}

// "fast", "fairly fast", "towards fast", "middle to fast", "not slow", ...
export function rangeText(key, lo, hi) {
  const { low, high } = TRAITS[key];
  const one = ["" + low, "fairly " + low, "middle", "fairly " + high, "" + high];
  if (lo === hi) return one[lo];
  if (lo === 0 && hi === 1) return "towards " + low;
  if (lo === 3 && hi === 4) return "towards " + high;
  if (lo === 1 && hi === 3) return "around the middle";
  if (lo === 0 && hi === 3) return "not " + high;
  if (lo === 1 && hi === 4) return "not " + low;
  if (lo === 0 && hi === 4) return "any";
  return `${one[lo]} to ${one[hi]}`;
}

// ---------- rules and the address ----------
// Genres: g=horror,war:main,gothic:inf,-romance,-erotica:inf  ("-" = exclude; "main" = as a genre,
// "inf" = as an influence; none = either). Same format as before, so old links keep working.
// Traits: t=momentum:3-4,tone:0  (levels 0-4). Older links used thirds: high/mid/low/-high/-low.
// "genre or influence" last, so the menu doesn't read as a question (decided 18 Dec 2026)
export const GENRE_HOW = [["main", "genre"], ["inf", "influence"], ["any", "genre or influence"]];

// Fiction and Nonfiction sit above the top-level genres (genres.json nonfiction_groups says which side
// each one is on). They aren't in the genre tree itself, but can be
// picked like a genre: g=-nonfiction. Picked that way they mean the book's side, which comes from its
// forms (engine prepare: a memoir is nonfiction whatever its genres).
export const SIDES = { fiction: "Fiction", nonfiction: "Nonfiction" };
const knownGenre = (db, id) => !!db.genreById[id] || Object.hasOwn(SIDES, id);
export const genreName = (db, id) => SIDES[id] || db.genreById[id].name;
function sideOf(db, tag) {
  const root = ancestors(db, tag)[0]?.id || tag;
  return (db.genres.nonfiction_groups || []).includes(root) ? "nonfiction" : "fiction";
}
const OLD_THIRDS = { high: [3, 4], low: [0, 1], mid: [1, 3], "-high": [0, 2], "-low": [2, 4] };

export function readRules(db, params) {
  const genres = [], traits = [];
  const single = currentId(db, params.get("genre"));
  if (single && knownGenre(db, single)) genres.push({ id: single, how: "any", out: false });
  for (const part of (params.get("g") || "").split(",").filter(Boolean)) {
    const out = part.startsWith("-");
    const [linked, how] = part.replace(/^-/, "").split(":"), id = currentId(db, linked);
    if (knownGenre(db, id) && !genres.some(r => r.id === id)) genres.push({ id, how: how === "main" || how === "inf" ? how : "any", out });
  }
  for (const part of (params.get("t") || "").split(",").filter(Boolean)) {
    const [key, value = ""] = part.split(":");
    if (!Object.hasOwn(TRAITS, key) || traits.some(r => r.key === key)) continue;
    let range = Object.hasOwn(OLD_THIRDS, value) ? OLD_THIRDS[value] : null;
    const m = value.match(/^([0-4])(?:-([0-4]))?$/);
    if (m) range = [+m[1], +(m[2] ?? m[1])].sort();
    if (range) traits.push({ key, lo: range[0], hi: range[1] });
  }
  return { genres, traits };
}
export function writeRules(q, { genres, traits }) {
  if (genres.length) q.set("g", genres.map(r => (r.out ? "-" : "") + r.id + (r.how === "any" ? "" : ":" + r.how)).join(","));
  if (traits.length) q.set("t", traits.map(r => `${r.key}:${r.lo}${r.hi !== r.lo ? "-" + r.hi : ""}`).join(","));
}
export const prettyQuery = q => q.toString().replace(/%2C/g, ",").replace(/%3A/g, ":");

// a tag counts for a genre if it is that genre or anything below it
// "influence" means as an influence and not as a genre (genre pages count the same way)
export function hasGenre(db, book, id, how) {
  if (SIDES[id]) return book.side === id;   // Fiction / Nonfiction: the book's side, from its forms
  const main = book.primary.some(t => isUnder(db, t, id));
  if (how === "main") return main;
  const inf = book.influence.some(t => isUnder(db, t, id));
  return how === "inf" ? inf && !main : main || inf;
}
export const bookPasses = (db, book, rules) => rules.every(r => hasGenre(db, book, r.id, r.how) !== r.out);
// a series has a genre when any of its volumes does
export const groupPasses = (db, books, rules) => rules.every(r => books.some(b => hasGenre(db, b, r.id, r.how)) !== r.out);
export const traitPasses = (levelFor, rules) => rules.every(r => { const l = levelFor(r.key); return l != null && l >= r.lo && l <= r.hi; });

// ---------- the bar ----------
// A select is as wide as its longest option; make it as wide as the chosen one (plus its arrow).
const ruler = document.createElement("canvas").getContext("2d");
export function fitSelects(root) {
  for (const sel of root.querySelectorAll("select.f-pick, select.how")) {
    const style = getComputedStyle(sel);
    ruler.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const text = (sel.selectedOptions[0]?.textContent || "").trim();
    sel.style.width = Math.ceil(ruler.measureText(text).width) + 24 + "px";
  }
}
const scale = (lo, hi, cls = "") => `<span class="scale${cls}" aria-hidden="true">${[0, 1, 2, 3, 4].map(i =>
  `<i${lo != null && i >= lo && i <= hi ? ' class="on"' : ""}></i>`).join("")}</span>`;

// Puts the Include / Exclude / Traits rows into `box` and wires them. `state` = { genres, traits };
// `changed()` is called after every edit (the page filters, writes the address, then calls draw()).
export function filterBar(db, state, changed, box) {
  box.innerHTML = rowsHtml;
  const $ = id => document.getElementById(id);
  // the genre list: top-level genres (Fiction / Nonfiction), an arrow opens a genre's sub-genres,
  // and typing searches every genre at any depth. One list serves Include and Exclude.
  const gpop = $("genre-pop");
  const branch = id => children(db, id).map(node).join("");
  const node = n => {
    const kids = children(db, n.id).length;
    return `<li><div class="g-line"><button type="button" class="g-pick" data-id="${n.id}">${genreHtml(n.name)}</button>${kids
      ? `<button type="button" class="g-open" tabindex="-1" data-id="${n.id}" aria-expanded="false" aria-label="Show the sub-genres of ${esc(n.name)} (${kids})">▸</button>` : ""}</div>${
      kids ? `<ul hidden>${branch(n.id)}</ul>` : ""}</li>`;
  };
  const sides = groups(db);
  const sideNode = id => `<li><div class="g-line"><button type="button" class="g-pick" data-id="${id}">${SIDES[id]}</button><button type="button" class="g-open" tabindex="-1" data-id="${id}" aria-expanded="false" aria-label="Show the genres of ${SIDES[id]} (${sides[id].length})">▸</button></div><ul hidden>${sides[id].map(node).join("")}</ul></li>`;
  gpop.innerHTML = `<input type="search" class="g-search" placeholder="Search genres" aria-label="Search genres" autocomplete="off">
    <div class="g-tree"></div>
    <div class="g-results" hidden></div>`;
  const gsearch = gpop.querySelector(".g-search"), gtree = gpop.querySelector(".g-tree"), gresults = gpop.querySelector(".g-results");
  // "Fiction › Horror", or "Historical fiction + Mystery" for a genre with two parents
  const path = id => {
    const parents = parentGenres(db, id);
    return parents.length > 1 ? parents.map(n => genreHtml(n.name)).join(" + ")
      : [SIDES[sideOf(db, id)], ...ancestors(db, id).map(n => genreHtml(n.name))].join(" › ");
  };
  gsearch.addEventListener("input", () => {
    const q = fold(gsearch.value.trim());
    gtree.hidden = !!q; gresults.hidden = !q;
    if (!q) return;
    const hits = db.genres.nodes.filter(n => fold(n.name).includes(q))
      .sort((a, b) => (fold(a.name).startsWith(q) ? 0 : 1) - (fold(b.name).startsWith(q) ? 0 : 1) || a.name.localeCompare(b.name));
    gresults.innerHTML = hits.length ? hits.map(n => `<button type="button" class="g-pick" data-id="${n.id}">${genreHtml(n.name)}${
      ` <span class="g-path">in ${path(n.id)}</span>`}</button>`).join("") : `<p class="g-none">No genre matches.</p>`;
  });
  gsearch.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); gresults.querySelector("button.g-pick")?.click(); } });
  // keyboard: Down/Up through the genres on screen, Right opens a genre or steps into it, Left folds it
  // or steps back to its parent, Up from the top returns to the search box (Enter picks, as a button)
  const visible = () => [...gpop.querySelectorAll(gtree.hidden ? ".g-results button.g-pick" : ".g-tree button.g-pick")].filter(b => b.offsetParent);
  const arrowOf = pick => pick.parentElement.querySelector("button.g-open");
  const toggle = (arrow, opening) => { if (arrow && (arrow.getAttribute("aria-expanded") === "true") !== opening) arrow.click(); };
  gpop.addEventListener("keydown", e => {
    if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return;
    const here = e.target, list = visible();
    if (here === gsearch) {
      if (e.key !== "ArrowDown") return;
      e.preventDefault(); list[0]?.focus(); return;
    }
    if (!here.matches("button.g-pick")) return;
    e.preventDefault();
    const i = list.indexOf(here), arrow = arrowOf(here);
    if (e.key === "ArrowDown") list[i + 1]?.focus();
    else if (e.key === "ArrowUp") (i > 0 ? list[i - 1] : gsearch).focus();
    else if (gtree.hidden) return;
    else if (e.key === "ArrowRight") {
      if (!arrow) return;
      if (arrow.getAttribute("aria-expanded") === "true") here.closest("li").querySelector(":scope > ul button.g-pick")?.focus();
      else toggle(arrow, true);
    } else {
      if (arrow?.getAttribute("aria-expanded") === "true") toggle(arrow, false);
      else here.closest("ul").closest("li")?.querySelector(":scope > .g-line > button.g-pick")?.focus();
    }
  });
  let addingOut = false;
  const openGenres = (out, show) => {
    for (const id of ["add-in", "add-out"]) $(id).setAttribute("aria-expanded", show && id === (out ? "add-out" : "add-in"));
    if (!show) { gpop.hidden = true; return; }
    addingOut = out;
    // the tree has every genre, so it's made when it's first opened, not while the page is loading
    if (!gtree.firstChild) gtree.innerHTML = `<ul>${sideNode("fiction")}${sideNode("nonfiction")}</ul>`;
    $(out ? "add-out" : "add-in").closest(".f-row").append(gpop);   // sits under the row that opened it
    gsearch.value = ""; gtree.hidden = false; gresults.hidden = true;
    gpop.querySelectorAll(".g-tree li > ul").forEach(u => { u.hidden = true; });
    gpop.querySelectorAll("button.g-open").forEach(b => { b.setAttribute("aria-expanded", "false"); b.textContent = "▸"; });
    gpop.querySelectorAll("button.g-pick").forEach(b => b.classList.toggle("set", state.genres.some(r => r.id === b.dataset.id)));
    gpop.hidden = false;
    gtree.scrollTop = 0;
    if (matchMedia("(hover: hover)").matches) gsearch.focus();   // no keyboard popping up on phones
  };
  for (const [id, out] of [["add-in", false], ["add-out", true]]) {
    $(id).addEventListener("click", e => { e.stopPropagation(); openGenres(out, gpop.hidden || addingOut !== out); });
  }
  gpop.addEventListener("click", e => {
    e.stopPropagation();
    const arrow = e.target.closest("button.g-open");
    if (arrow) {
      const li = arrow.closest("li"), opening = li.querySelector(":scope > ul").hidden;
      // opening shows one level; folding closes everything below too
      for (const [u, a] of opening ? [[li.querySelector(":scope > ul"), arrow]] : [...li.querySelectorAll("ul")].map(u => [u, u.parentElement.querySelector(":scope > .g-line > button.g-open")])) {
        u.hidden = !opening; a.setAttribute("aria-expanded", opening); a.textContent = opening ? "▾" : "▸";
      }
      return;
    }
    const pick = e.target.closest("button.g-pick");
    if (!pick) return;
    const g = pick.dataset.id, rule = state.genres.find(r => r.id === g);
    if (rule) rule.out = addingOut; else state.genres.push({ id: g, how: "main", out: addingOut });   // new picks count as a genre (decided 18 Dec 2026)
    openGenres(addingOut, false);
    changed();
  });
  document.addEventListener("click", () => { if (!gpop.hidden) openGenres(addingOut, false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !gpop.hidden) { openGenres(addingOut, false); $(addingOut ? "add-out" : "add-in").focus(); } });
  for (const box of [$("genre-in"), $("genre-out")]) {
    box.addEventListener("change", e => { const s = e.target.closest("select.how"); if (s) { state.genres[+s.dataset.i].how = s.value; changed(); } });
    box.addEventListener("click", e => { const b = e.target.closest("button.x"); if (b) { state.genres.splice(+b.dataset.i, 1); changed(); } });
  }

  // the trait list: every trait on one line, its two end words around five boxes
  const pop = $("trait-pop");
  pop.innerHTML = `<p class="pop-note">Click a box, or drag (or shift-click) across several. Each box is about a fifth of the catalogue.</p>` +
    Object.entries(TRAITS).map(([key, t]) => `<div class="trait-line" data-key="${key}"><span class="t-name">${t.name}</span>
      <span class="t-end l">${t.low}</span><span class="boxes">${[0, 1, 2, 3, 4].map(i =>
        `<button type="button" class="box" data-i="${i}" aria-label="${t.name}: ${esc(rangeText(key, i, i))}"></button>`).join("")}</span>
      <span class="t-end">${t.high}</span></div>`).join("");
  const setRange = (key, lo, hi) => {
    const r = state.traits.find(x => x.key === key);
    if (lo == null) state.traits = state.traits.filter(x => x.key !== key);
    else if (r) Object.assign(r, { lo, hi }); else state.traits.push({ key, lo, hi });
    changed();
  };
  let anchor = null, dragged = false;
  pop.addEventListener("pointerdown", e => {
    const b = e.target.closest("button.box");
    if (!b) return;
    anchor = { key: b.closest(".trait-line").dataset.key, i: +b.dataset.i };
    dragged = false;
    b.releasePointerCapture?.(e.pointerId);   // let the pointer move onto the next boxes
  });
  pop.addEventListener("pointerover", e => {
    const b = e.target.closest("button.box");
    if (!b || !anchor || !(e.buttons & 1) || b.closest(".trait-line").dataset.key !== anchor.key) return;
    const i = +b.dataset.i;
    if (i === anchor.i && !dragged) return;
    dragged = true;
    setRange(anchor.key, Math.min(anchor.i, i), Math.max(anchor.i, i));
  });
  document.addEventListener("pointerup", () => { anchor = null; });
  pop.addEventListener("click", e => {
    const b = e.target.closest("button.box");
    if (!b) return;
    if (dragged) { dragged = false; return; }
    const key = b.closest(".trait-line").dataset.key, i = +b.dataset.i;
    const r = state.traits.find(x => x.key === key);
    if (e.shiftKey && r) setRange(key, Math.min(r.lo, i), Math.max(r.hi, i));
    else if (r && r.lo === i && r.hi === i) setRange(key, null);   // clicking the only chosen box clears it
    else setRange(key, i, i);
  });
  const open = show => { pop.hidden = !show; $("add-trait").setAttribute("aria-expanded", show); };
  $("add-trait").addEventListener("click", e => { e.stopPropagation(); open(pop.hidden); });
  $("traits").addEventListener("click", e => {
    const x = e.target.closest("button.x");
    if (x) { state.traits.splice(+x.dataset.i, 1); changed(); return; }
    if (e.target.closest("button.range")) { e.stopPropagation(); open(true); }
  });
  document.addEventListener("click", e => { if (!pop.hidden && !pop.contains(e.target)) open(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) { open(false); $("add-trait").focus(); } });

  const genreChip = (r, i) => {
    const name = genreName(db, r.id);
    return `<span class="f-chip"><span>${genreHtml(name)}</span> <select class="how" data-i="${i}" aria-label="${esc(name)}: count it as">${GENRE_HOW.map(([v, text]) =>
      `<option value="${v}"${v === r.how ? " selected" : ""}>${text}</option>`).join("")}</select><button type="button" class="x" data-i="${i}" aria-label="Remove ${esc(name)}">✕</button></span>`;
  };
  const draw = () => {
    $("genre-in").innerHTML = state.genres.map((r, i) => r.out ? "" : genreChip(r, i)).join("");
    $("genre-out").innerHTML = state.genres.map((r, i) => r.out ? genreChip(r, i) : "").join("");
    $("traits").innerHTML = state.traits.map((r, i) => {
      const t = TRAITS[r.key];
      return `<span class="f-chip">${t.name} ${scale(r.lo, r.hi, " small")}<button type="button" class="range">${esc(rangeText(r.key, r.lo, r.hi))}</button><button type="button" class="x" data-i="${i}" aria-label="Remove ${t.name}">✕</button></span>`;
    }).join("");
    for (const line of pop.querySelectorAll(".trait-line")) {
      const r = state.traits.find(x => x.key === line.dataset.key);
      line.classList.toggle("set", !!r);
      line.querySelectorAll("button.box").forEach((b, i) => {
        const on = !!r && i >= r.lo && i <= r.hi;
        b.classList.toggle("on", on);
        b.setAttribute("aria-pressed", on);
      });
    }
    $("add-trait").textContent = state.traits.length ? "+ Add or change a trait" : "+ Add a trait";
    fitSelects(box.closest(".fbar") || box);
  };
  document.fonts?.ready.then(() => fitSelects(box.closest(".fbar") || box));   // widths measured in the site font
  return { draw };
}

// The rows' HTML, the same on both pages
const rowsHtml = `
    <div class="f-row"><span class="f-label">Include</span><span class="f-chips" id="genre-in"></span>
      <button type="button" class="f-link" id="add-in" aria-expanded="false">+ Add a genre</button>
      <div class="genre-pop" id="genre-pop" hidden></div></div>
    <div class="f-row"><span class="f-label">Exclude</span><span class="f-chips" id="genre-out"></span>
      <button type="button" class="f-link" id="add-out" aria-expanded="false">+ Add a genre</button></div>
    <div class="f-row f-traits"><span class="f-label">Traits</span><span class="f-chips" id="traits"></span>
      <button type="button" class="f-link" id="add-trait" aria-expanded="false">+ Add a trait</button>
      <div class="trait-pop" id="trait-pop" hidden></div></div>`;
