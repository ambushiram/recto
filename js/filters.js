// The filter bar shared by Books (browse.html) and Series (series-all.html), decided 17 Dec 2026:
// plain-text rows (Sort / Include / Exclude / Traits), genres counted "as a genre", "as an
// influence" or either, and traits picked on a five-step scale, one level or a span.
import { esc } from "./ui.js";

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
  db.fifths ??= {};
  db.fifths[key] ??= fifthCuts(db.books.map(b => b.metrics[key]));
  return levelOf(db.fifths[key], book.metrics[key]);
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
export const GENRE_HOW = [["any", "genre or influence"], ["main", "genre"], ["inf", "influence"]];
const OLD_THIRDS = { high: [3, 4], low: [0, 1], mid: [1, 3], "-high": [0, 2], "-low": [2, 4] };

export function readRules(db, params) {
  const genres = [], traits = [];
  if (params.get("genre") && db.genreById[params.get("genre")]) genres.push({ id: params.get("genre"), how: "any", out: false });
  for (const part of (params.get("g") || "").split(",").filter(Boolean)) {
    const out = part.startsWith("-");
    const [id, how] = part.replace(/^-/, "").split(":");
    if (db.genreById[id] && !genres.some(r => r.id === id)) genres.push({ id, how: how === "main" || how === "inf" ? how : "any", out });
  }
  for (const part of (params.get("t") || "").split(",").filter(Boolean)) {
    const [key, value = ""] = part.split(":");
    if (!TRAITS[key] || traits.some(r => r.key === key)) continue;
    let range = OLD_THIRDS[value];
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
const under = (db, tag, id) => { for (let g = tag; g; g = db.genreById[g]?.parent) if (g === id) return true; return false; };
// "influence" means as an influence and not as a genre (genre pages count the same way)
export function hasGenre(db, book, id, how) {
  const main = book.primary.some(t => under(db, t, id));
  if (how === "main") return main;
  const inf = book.influence.some(t => under(db, t, id));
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
  for (const sel of root.querySelectorAll("select.f-pick, select.f-add, select.how")) {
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
  const options = `<option value="">+ Add a genre</option>` + db.genres.nodes.map(n =>
    `<option value="${n.id}">${"  ".repeat(db.depthOf(n.id))}${esc(n.name)}</option>`).join("");
  for (const [id, out] of [["add-in", false], ["add-out", true]]) {
    $(id).innerHTML = options;
    $(id).addEventListener("change", () => {
      const g = $(id).value;
      $(id).value = "";
      if (!g) return;
      const rule = state.genres.find(r => r.id === g);
      if (rule) rule.out = out; else state.genres.push({ id: g, how: "any", out });
      changed();
    });
  }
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
    const name = db.genreById[r.id].name;
    return `<span class="f-chip">${esc(name)} <select class="how" data-i="${i}" aria-label="${esc(name)}: count it as">${GENRE_HOW.map(([v, text]) =>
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
      <select class="f-add" id="add-in" aria-label="Include a genre"></select></div>
    <div class="f-row"><span class="f-label">Exclude</span><span class="f-chips" id="genre-out"></span>
      <select class="f-add" id="add-out" aria-label="Exclude a genre"></select></div>
    <div class="f-row f-traits"><span class="f-label">Traits</span><span class="f-chips" id="traits"></span>
      <button type="button" class="f-link" id="add-trait" aria-expanded="false">+ Add a trait</button>
      <div class="trait-pop" id="trait-pop" hidden></div></div>`;
