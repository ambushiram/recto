// tour.js - the tour of the site (18 Dec 2026; notes/2026-12-18-tour.md, tests t37)
// A first visit, on whatever page, gets a small offer in the corner (phones: the bottom) of the screen. The tour is 7 steps
// across pages (Iram, 28 Dec 2026); Info also starts the full one, 16 steps. Each step opens its page, darkens everything but one part (Iram, 25 Dec 2026) and explains
// that part in a box beside it (on phones: at the bottom of the screen). Remembered in this browser: localStorage "recto-tour" once the offer is answered
// (never offered again) and "recto-tour-step" while a tour is running, so it carries on across pages
// (local, not session storage: a link opened from a chat app can land in another tab; a step older
// than 30 minutes counts as abandoned). "Tour" in the footer, the phone menu and Info starts it again.
// layout.js loads this on every page: resumeTour() shows the offer or the current step.

import { prepare, shown } from "./ahead.js";
import { firstScreen } from "./first-screen.js";

const ANSWERED = "recto-tour";
const STEP = "recto-tour-step", STALE = 30 * 60 * 1000;

// page: where the step happens; match: the address it counts as (book pages swap to book-6.html once loaded)
// the full tour, started from Info
const FULL = [
  { page: "index.html", match: /\/(index\.html)?$/, target: ".hero",
    text: "incunable is a site for finding books to read. You can browse its catalogue by genre and by how books read, get recommendations from books you liked and, with an account, rate and review books and make lists. This tour goes through each part of the site." },
  { page: "index.html", match: /\/(index\.html)?$/, target: ".search-wrap",
    text: "The search is on every page. It finds books, authors, series and genres." },
  { page: "browse.html", match: /\/browse\.html$/, target: ".fbar",
    text: "Books has the whole catalogue, shuffled daily. This bar narrows it down by genre, form, audience, year, language and traits such as pace or tone. It can also sort by highest rated. Random book, below it, opens one of the matches." },
  { page: "browse.html?g=psychological_fiction,-war&from=2000&t=tone:3-4", match: /\/browse\.html$/, target: ".fbar",
    text: "For example, these filters show psychological fiction published since 2000, on the bleak side, leaving out books about war." },
  { page: "series-all.html?sort=volumes", match: /\/series-all\.html$/, target: ".fbar",
    text: "Series can be filtered by genre, year and traits too. Here the longest come first; they can also be sorted by title, author, date or rating." },
  { page: "book.html?id=6", match: /\/book(-\d+)?\.html$/, target: ".band",
    text: "A book page shows the book's genres, its influences (genres it only borrows from), its rating and its traits: where it differs most from the rest of the catalogue. With an account, you can rate it here, mark it as read or add it to Want to read. Only you can see those two lists." },
  { page: "book.html?id=6", match: /\/book(-\d+)?\.html$/, target: "#similar",
    text: "Similar books are matched on genres and traits. Below them are readers' reviews and comments; posting needs an account." },
  { page: "author.html?name=stephen_king", match: /\/author(-\w+)?\.html$/, target: ".band",
    text: "Every author has a page with the genres and traits most typical of their books. Below are all their books in the catalogue, grouped by series, as a list or a grid." },
  { page: "series.html?id=66", match: /\/series(-\d+)?\.html$/, target: ".vol-rows",
    text: "Every series has a page with its volumes in reading order, then similar series and books. Recommendations only ever suggest a series' first book." },
  { page: "genre.html?id=horror", match: /\/genre(-\w+)?\.html$/, target: ".genre-head",
    text: "Genres, in the menu, lists every genre and its sub-genres. Each has a page like this one: what the genre is, its sub-genres, then books that have it as a genre and books that have it as an influence." },
  { page: "recommend.html", match: /\/recommend\.html$/, target: ".adder-box",
    text: "Add a few books you liked and Recommend finds more like them, or try one of the ready-made sets. Once you've rated 5 books, this page also suggests books from your ratings." },
  { page: "recommend.html", match: /\/recommend\.html$/, act: 'button[data-set="0"]', target: "#results:not(:empty)",
    text: "Here the first set (The Stranger, Notes from Underground and The Trial) has been run. Each suggestion lists what it shares with the picks. When picks point in different directions, they're split by taste." },
  { page: "start.html", match: /\/start\.html$/, target: "#quiz",
    text: "Not sure where to begin? Four short questions pick from a list of books that are easy to get into. Every question is optional." },
  { page: "lists.html", match: /\/lists\.html$/, target: "#lists",
    text: "First incunable 126, the site's own list, then lists made by readers. With an account you can make your own and upvote others." },
  { page: "profile.html?u=ifh", match: /\/profile\.html$/, target: "#profile-band",
    text: "Every reader has a profile with 5 favourite books, their ratings, reviews and lists. There are no avatars or follower counts. Once you've rated 20 books, yours also shows you readers with similar taste." },
  { page: "profile.html?u=ifh", match: /\/profile\.html$/, target: ".site-foot",
    text: `That's the tour. With an account (<a href="account.html?mode=signup">create one</a>) you can also import ratings from another site, in Settings. If a book is missing, send it with Suggest a book, down here. You can also switch colours or take the tour again.` },
];

// the tour new visitors are offered: the main parts, ending where they can try something themselves
const [BOOK, SIMILAR, LISTS] = [".band", "#similar", "#lists"].map(target => FULL.find(step => step.target === target));
const SHORT = [
  { ...FULL[0],
    text: "incunable is a site for finding books to read. You can browse its catalogue by genre and by how books read, get recommendations from books you liked and, with an account, rate and review books and make lists. This tour shows the main parts." },
  { ...FULL[3],
    text: "Books has the whole catalogue. This bar narrows it down by genre, form, year, language and traits such as pace or tone. The filters here show psychological fiction published since 2000, on the bleak side, leaving out books about war." },
  BOOK, SIMILAR,
  { page: "recommend.html", match: /\/recommend\.html$/, act: 'button[data-set="0"]', target: "#results:not(:empty)",
    text: "Recommend finds books from a few you liked, here The Stranger, Notes from Underground and The Trial. Each suggestion lists what it shares with them. When your books point in different directions, the suggestions are split by taste." },
  LISTS,
  { page: "recommend.html", match: /\/recommend\.html$/, target: ".adder-box",
    text: `That's the tour. To get your own recommendations, add a few books you liked here. With an account (<a href="account.html?mode=signup">create one</a>) you can also rate books and import ratings from another site. There's a longer tour on the <a href="info.html">Info page</a>, which also covers series, authors, genres and profiles.` },
];

const store = {
  get: (area, key) => { try { return window[area].getItem(key); } catch { return null; } },
  set: (area, key, value) => { try { value == null ? window[area].removeItem(key) : window[area].setItem(key, value); } catch {} },
};
// the running tour: its step (0: none is running) and which of the two it is
const running = () => {
  try { const { n, at, full } = JSON.parse(store.get("localStorage", STEP)); return { n: Date.now() - at < STALE ? n : 0, steps: full ? FULL : SHORT }; }
  catch { return { n: 0, steps: SHORT }; }
};
const setStep = (n, steps) => store.set("localStorage", STEP, n ? JSON.stringify({ n, at: Date.now(), full: steps === FULL }) : null);
const pageUrl = page => new URL("../" + page, import.meta.url).href;

let watch = null;   // stops keeping the lit part and the box in place

function clear() {
  watch?.();
  watch = null;
  document.querySelectorAll(".tour, .tour-dim").forEach(el => el.remove());
  document.querySelectorAll(".tour-mark").forEach(el => el.classList.remove("tour-mark"));
  document.body.style.paddingBottom = "";
}

// the box, at the bottom of the screen (light() moves a step's box beside its part on computers); the page gets room underneath so nothing ends up hidden behind it
function showBox(html, focus) {
  clear();
  const box = document.createElement("div");
  box.className = "tour";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Tour of incunable");
  box.innerHTML = html;
  document.body.append(box);
  document.body.style.paddingBottom = box.offsetHeight + 24 + "px";
  if (focus) box.querySelector(".button")?.focus({ preventScroll: true });
  return box;
}

// Everything but the part a step explains goes dark: an empty frame laid over that part, whose shadow covers
// the rest of the page. It scrolls with the page and lets clicks through. Until the page has drawn the part,
// all of the page is dark.
function light(selector, box) {
  const dim = document.createElement("div");
  dim.className = "tour-dim";
  document.body.append(dim);
  const place = () => {
    const root = document.documentElement, rect = document.querySelector(selector)?.getBoundingClientRect();
    dim.style.setProperty("--reach", root.scrollHeight + root.clientWidth + "px");
    dim.classList.toggle("lit", !!rect);
    beside(box, rect);
    if (!rect) return;
    const gap = 6, left = Math.max(0, rect.left - gap), right = Math.min(root.clientWidth, rect.right + gap);
    const top = Math.max(0, rect.top + scrollY - gap), bottom = Math.min(root.scrollHeight, rect.bottom + scrollY + gap);
    Object.assign(dim.style, { left: left + scrollX + "px", top: top + "px", width: right - left + "px", height: bottom - top + "px" });
  };
  place();
  const sizes = new ResizeObserver(place);
  sizes.observe(document.body);
  for (const type of ["scroll", "resize"]) addEventListener(type, place, { passive: true });
  watch = () => {
    sizes.disconnect();
    for (const type of ["scroll", "resize"]) removeEventListener(type, place);
  };
  return place;
}

// On computers a step's box sits under the part it explains (Iram, 25 Dec 2026). A part too tall for that has it
// on its right if there's room, otherwise low in the middle of the screen, over the part.
// Phones keep it at the bottom of the screen (style.css).
function beside(box, rect) {
  if (matchMedia("(max-width: 760px)").matches) { box.style.left = box.style.top = ""; return; }
  const gap = 20, edge = 16, wide = document.documentElement.clientWidth, w = box.offsetWidth, h = box.offsetHeight;
  const lowest = innerHeight - h - edge;
  let left = (wide - w) / 2, top = lowest;
  if (rect) {
    const right = rect.right + gap;
    if (rect.bottom + gap > lowest && right + w + edge <= wide) { left = right; top = Math.max(rect.top - 6, 80); }
    else { left = (rect.left + rect.right - w) / 2; top = rect.bottom + gap; }
  }
  box.style.left = Math.max(edge, Math.min(left, wide - w - edge)) + "px";
  box.style.top = Math.max(edge, Math.min(top, lowest)) + "px";
}

function offer() {
  const box = showBox(`<p class="tour-text">New to incunable? A short tour of the site, about 2 minutes.</p>
    <div class="tour-bar"><button type="button" class="button">Start tour</button><button type="button" class="link-button">No thanks</button></div>`);
  const [start, no] = box.querySelectorAll("button");
  start.addEventListener("click", () => startTour());
  no.addEventListener("click", () => { store.set("localStorage", ANSWERED, "declined"); clear(); });
}

function endTour() {
  store.set("localStorage", ANSWERED, "taken");
  setStep(0);
  clear();
}

function go(n, steps) {
  const now = running(), from = now.steps[now.n - 1], step = steps[n - 1];
  setStep(n, steps);
  if (from && from.page === step.page && step.match.test(location.pathname)) showStep(n, steps, true);   // same page: no reload
  else location.href = pageUrl(step.page);
}

// the box shows at once; the part is lit and scrolled to as soon as the page has drawn it
// (book and profile pages draw after their data loads), and again if the page redraws it
async function showStep(n, steps, focus) {
  const step = steps[n - 1], last = n === steps.length;
  const box = showBox(`<p class="tour-text">${step.text}</p>
    <div class="tour-bar"><span class="tour-count">${n} of ${steps.length}</span>
      ${n > 1 ? `<button type="button" class="link-button" data-go="back">Back</button>` : ""}
      <button type="button" class="button" data-go="next">${last ? "Finish" : "Next"}</button>
      ${last ? "" : `<button type="button" class="link-button" data-go="end">End tour</button>`}</div>`, focus);
  box.addEventListener("click", event => {
    const which = event.target.closest("[data-go]")?.dataset.go;
    if (which === "back") go(n - 1, steps);
    else if (which === "next") last ? endTour() : go(n + 1, steps);
    else if (which === "end") endTour();
  });
  box.classList.add("step");
  document.body.style.paddingBottom = box.offsetHeight + 40 + "px";
  // the next step's page gets ready while this one is read (once this page is there)
  const after = steps[n]?.page;
  firstScreen().then(() => { if (box.isConnected) prepare(after && after !== step.page ? pageUrl(after) : null); });
  const place = light(step.target, box);
  const header = document.querySelector(".top");
  const topRoom = () => (header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0) + 24;
  // while the page is still loading, the part can move (the footer, once a profile has drawn): scroll again,
  // for 5 seconds, unless the reader has started scrolling themselves
  let acted = !step.act, readerMoved = false;                               // a step can click something first (a ready-made set)
  const moved = () => { readerMoved = true; };
  for (const type of ["wheel", "touchstart", "keydown"]) addEventListener(type, moved, { once: true, passive: true });
  const scrollTo = target => window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - topRoom()), behavior: "instant" });
  for (let i = 0; i < 150 && box.isConnected; i++) {                      // up to 15 seconds
    if (!acted) { const button = document.querySelector(step.act); if (button) { button.click(); acted = true; } }
    const target = document.querySelector(step.target);
    if (target && !target.classList.contains("tour-mark")) {
      document.querySelectorAll(".tour-mark").forEach(el => el.classList.remove("tour-mark"));
      target.classList.add("tour-mark");
      scrollTo(target);
    } else if (target && i < 50 && !readerMoved && Math.abs(target.getBoundingClientRect().top - topRoom()) > 40) {
      scrollTo(target);   // at the end of the page this goes as far as it can
    }
    place();
    await new Promise(r => setTimeout(r, 100));
  }
  for (const type of ["wheel", "touchstart", "keydown"]) removeEventListener(type, moved);
}

// "Tour" links (footer, phone menu, Info); full: the long one (Info's data-tour-start="full")
export function startTour(full = false) {
  store.set("localStorage", ANSWERED, "taken");
  const opener = document.getElementById("menu-open");
  if (opener?.getAttribute("aria-expanded") === "true") document.getElementById("menu-close")?.click();
  go(1, full ? FULL : SHORT);
}

// on every page load: carry on a running tour, or offer it once. layout.js calls this twice: at once
// (only to carry on), then when the closed-beta check has answered
export async function resumeTour(mayOffer = true) {
  await shown();   // opened ahead of a click: the step is only known once the reader is here
  if (document.querySelector(".tour")) return;
  const { n, steps } = running();
  if (n >= 1 && n <= steps.length) {
    if (steps[n - 1].match.test(location.pathname)) showStep(n, steps, true);
    else setStep(0);   // the reader went elsewhere: the tour ends quietly
    return;
  }
  if (mayOffer && !store.get("localStorage", ANSWERED) && document.getElementById("header")?.dataset.page !== "mod") offer();
}
