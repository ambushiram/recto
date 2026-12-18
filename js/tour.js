// tour.js - the tour of the site (18 Dec 2026; notes/2026-12-18-tour.md, tests t37)
// A first visit, on whatever page, gets a small offer at the bottom of the screen. The tour is 8 steps
// across pages; each opens its page, outlines one part and explains it in a box fixed to the bottom
// of the screen. Remembered in this browser: localStorage "recto-tour" once the offer is answered
// (never offered again), sessionStorage "recto-tour-step" while a tour is running (so it carries on
// across pages). "Tour" in the footer, the phone menu and About starts it again (layout.js).
// layout.js loads this on every page: resumeTour() shows the offer or the current step.

const ANSWERED = "recto-tour";
const STEP = "recto-tour-step";

// page: where the step happens; match: the address it counts as (book pages swap to book-6.html once loaded)
const STEPS = [
  { page: "index.html", match: /\/(index\.html)?$/, target: ".hero",
    text: "Every book on recto has a reading profile: its genres, the genres it borrows from (influences) and traits such as pace, tone and how dense the prose is. This tour shows the main pages in 8 steps." },
  { page: "browse.html", match: /\/browse\.html$/, target: ".fbar",
    text: "Books has the whole catalogue. Include or leave out genres and add traits to narrow it down, for example fast-paced but bleak." },
  { page: "book.html?id=6", match: /\/book(-\d+)?\.html$/, target: ".band",
    text: "A book page shows the book's genres, its influences (genres it only borrows from) and its traits: where it differs most from the rest of the catalogue." },
  { page: "book.html?id=6", match: /\/book(-\d+)?\.html$/, target: "#similar",
    text: "Similar books are matched on genres and traits. Further down each book has ratings, reviews and a chat; posting needs an account." },
  { page: "recommend.html", match: /\/recommend\.html$/, target: ".rec-left",
    text: "Add a few books you liked and Recommend finds more like them. If your picks point in different directions, it splits them by taste. From your ratings works once you've rated 5 books." },
  { page: "start.html", match: /\/start\.html$/, target: "#quiz",
    text: "Not sure where to begin? Four short questions pick from a list of books that are easy to get into. Every question is optional." },
  { page: "lists.html", match: /\/lists\.html$/, target: "#lists",
    text: "Lists made by recto and by readers. With an account you can make your own and upvote others." },
  { page: "lists.html", match: /\/lists\.html$/, target: ".site-foot",
    text: `That's the tour. An account lets you rate, review and make lists (<a href="account.html?mode=signup">create one</a>). Down here you can switch colours or take the tour again.` },
];

const store = {
  get: (area, key) => { try { return window[area].getItem(key); } catch { return null; } },
  set: (area, key, value) => { try { value == null ? window[area].removeItem(key) : window[area].setItem(key, value); } catch {} },
};
const pageUrl = page => new URL("../" + page, import.meta.url).href;

function clear() {
  document.querySelector(".tour")?.remove();
  document.querySelectorAll(".tour-mark").forEach(el => el.classList.remove("tour-mark"));
  document.body.style.paddingBottom = "";
}

// the box, fixed to the bottom of the screen; the page gets room underneath so nothing ends up hidden behind it
function showBox(html, focus) {
  clear();
  const box = document.createElement("div");
  box.className = "tour";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Tour of recto");
  box.innerHTML = html;
  document.body.append(box);
  document.body.style.paddingBottom = box.offsetHeight + 24 + "px";
  if (focus) box.querySelector(".button")?.focus({ preventScroll: true });
  return box;
}

function offer() {
  const box = showBox(`<p class="tour-text">New to recto? A short tour of the main pages, about 2 minutes.</p>
    <div class="tour-bar"><button type="button" class="button">Start tour</button><button type="button" class="link-button">No thanks</button></div>`);
  const [start, no] = box.querySelectorAll("button");
  start.addEventListener("click", startTour);
  no.addEventListener("click", () => { store.set("localStorage", ANSWERED, "declined"); clear(); });
}

function endTour() {
  store.set("localStorage", ANSWERED, "taken");
  store.set("sessionStorage", STEP, null);
  clear();
}

function go(n) {
  store.set("sessionStorage", STEP, String(n));
  const step = STEPS[n - 1];
  if (step.match.test(location.pathname)) showStep(n, true);
  else location.href = pageUrl(step.page);
}

// wait for the part to appear (book pages draw after the data loads), then scroll it near the top
async function showStep(n, focus) {
  const step = STEPS[n - 1];
  let target = null;
  for (let i = 0; i < 100 && !(target = document.querySelector(step.target)); i++) await new Promise(r => setTimeout(r, 100));
  if (String(n) !== store.get("sessionStorage", STEP)) return;   // ended or moved on while waiting
  const last = n === STEPS.length;
  const box = showBox(`<p class="tour-text">${step.text}</p>
    <div class="tour-bar"><span class="tour-count">${n} of ${STEPS.length}</span>
      ${n > 1 ? `<button type="button" class="link-button" data-go="back">Back</button>` : ""}
      <button type="button" class="button" data-go="next">${last ? "Finish" : "Next"}</button>
      <button type="button" class="link-button" data-go="end">End tour</button></div>`, focus);
  box.addEventListener("click", event => {
    const which = event.target.closest("[data-go]")?.dataset.go;
    if (which === "back") go(n - 1);
    else if (which === "next") last ? endTour() : go(n + 1);
    else if (which === "end") endTour();
  });
  if (!target) return;
  target.classList.add("tour-mark");
  const header = document.querySelector(".top");
  const topRoom = (header && getComputedStyle(header).position === "sticky" ? header.offsetHeight : 0) + 24;
  window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - topRoom), behavior: "instant" });
}

// "Tour" links (footer, phone menu, About)
export function startTour() {
  store.set("localStorage", ANSWERED, "taken");
  const opener = document.getElementById("menu-open");
  if (opener?.getAttribute("aria-expanded") === "true") document.getElementById("menu-close")?.click();
  go(1);
}

// on every page load: carry on a running tour, or offer it once
export function resumeTour() {
  const n = Number(store.get("sessionStorage", STEP));
  if (n >= 1 && n <= STEPS.length) {
    if (STEPS[n - 1].match.test(location.pathname)) showStep(n, true);
    else store.set("sessionStorage", STEP, null);   // the reader went elsewhere: the tour ends quietly
    return;
  }
  if (!store.get("localStorage", ANSWERED) && document.getElementById("header")?.dataset.page !== "mod") offer();
}
