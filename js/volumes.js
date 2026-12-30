// volumes.js - the volumes of a manga or comic that is one story in several books: the list under the panel of its page,
// your ratings of single volumes, and "Read up to volume" (Iram, 29 Dec 2026; reference/pages.md, Volumes).
// Loaded only by book pages that have volumes (data/volumes.json). Ratings of volumes don't count towards the book's own.

import { esc } from "./ui.js";
import { readPublic } from "./session.js";

// box: where the list goes; data: { volumes: [[title, year, blurb], ...] }
// reader: a promise of book.html's { R, signedIn, isRated(), isRead(), setRead(on), tell(text) }, or null if ratings can't be reached
// Returns { changed() }: to call after the book was rated or marked as read, or either was taken back.
export function showVolumes(book, data, box, actions, reader) {
  const count = data.volumes.length;
  let me = null, DB = null, upto = 0;   // DB: the volume tables (null = signed out, or not set up in the database yet)
  let all = null;                       // the reader's click on Show or Hide blurbs, for this visit
  let mine = {}, averages = {}, asked = false;

  const finished = () => !!me && (me.isRated() || me.isRead());
  const readTo = () => finished() ? count : upto;
  const showAll = () => all ?? finished();
  const shown = n => showAll() || (all === null && n <= readTo());

  box.innerHTML = `<details class="contents volumes"><summary><h2><span>${count} volumes <span class="side"></span></span><span class="arrow"></span></h2></summary>
    <p class="blurb-line"></p>
    <ol>${data.volumes.map(([title, year], i) => `<li data-n="${i + 1}"><span class="n">${i + 1}</span>
      <span class="name"><span class="t">${esc(title || `Volume ${i + 1}`)}</span> <span class="year">${year}</span><span class="done"></span></span>
      <span class="rate"><span class="avg"></span><span class="own"></span></span><p class="blurb" hidden></p></li>`).join("")}</ol></details>`;
  const details = box.firstElementChild, line = box.querySelector(".blurb-line");
  const rows = [...box.querySelectorAll("li")];

  function paint() {
    const to = readTo();
    box.querySelector(".side").textContent = to && to < count ? `read up to volume ${to}` : "";
    rows.forEach((row, i) => {
      const text = data.volumes[i][2], blurb = row.querySelector(".blurb");
      row.classList.toggle("read", i < to);
      row.querySelector(".done").textContent = i < to ? " · read" : "";
      blurb.hidden = !text || !shown(i + 1);
      blurb.textContent = blurb.hidden ? "" : text;   // not in the page until it's shown
      row.querySelector(".avg").textContent = averages[i + 1] ?? "";
      row.querySelector(".avg").title = averages[i + 1] ? "Average rating" : "";
    });
    const part = all === null && !finished() && to > 0;
    const [text, label] = showAll() ? ["", "Hide blurbs"] : part ? [`Blurbs are shown up to volume ${to}. Later ones may contain spoilers. `, "Show all"]
      : ["Blurbs may contain spoilers. ", "Show blurbs"];
    line.innerHTML = `${text}<button type="button" class="link-button">${label}</button>`;
    line.lastElementChild.addEventListener("click", () => { all = !showAll(); paint(); line.lastElementChild.focus(); });
    const select = document.getElementById("read-upto");
    if (select) select.value = String(to);
  }

  // averages and your own ratings are asked for once the list is open
  async function askRatings() {
    if (asked) return;
    asked = true;
    try {
      for (const { part, average } of await readPublic(`rpc/volume_averages?book=${book.id}`)) averages[part] = Number(average).toFixed(1);
    } catch (e) { console.warn("Volume averages not available:", e); }
    paint();
  }
  let widgets = false;
  async function askMine() {
    if (!DB || widgets) return;
    widgets = true;
    try { mine = await DB.volumeRatings(book.id); }
    catch (e) { console.warn("Volume ratings not available:", e); return; }
    rows.forEach((row, i) => {
      const own = row.querySelector(".own");
      me.R.starWidget(own, mine[i + 1] ?? null, async stars => {
        try { await DB.rateVolume(book.id, i + 1, stars); }
        catch (e) { me.tell(/row-level security/i.test(e?.message || "") ? "You can rate up to 300 volumes a day." : "That didn't save. Try again later."); throw e; }
      }, { again: true });
      own.querySelector(".stars").classList.add("small");
      own.querySelector(".stars").setAttribute("aria-label", `Your rating of volume ${i + 1}`);
    });
  }
  details.addEventListener("toggle", () => { if (details.open) { askRatings(); askMine(); } });

  function addSelect() {
    const label = document.createElement("label");
    label.className = "upto";
    label.title = "Only you can see this";
    label.innerHTML = `Read up to volume <select id="read-upto"><option value="0">–</option>${rows.map((_, i) => `<option>${i + 1}</option>`).join("")}</select>`;
    actions.append(label);
    const select = label.lastElementChild;
    select.addEventListener("change", async () => {
      const to = Number(select.value);
      if (me.isRated() && to < count) { me.tell("Books you've rated always count as read. To unmark this one, remove your rating first."); return paint(); }
      select.disabled = true;
      try {
        // the last volume is the same as Have read, which keeps it; anything less isn't read yet
        await DB.setReadUpTo(book.id, to === count ? 0 : to);
        upto = to === count ? 0 : to;
        if (me.isRead() !== (to === count)) await me.setRead(to === count);
      } catch (e) {
        console.warn("Read up to volume:", e);
        me.tell("That didn't save. Try again later.");
      }
      select.disabled = false;
      paint();
    });
  }

  paint();
  (async () => {
    me = await reader;
    if (!me?.signedIn) { me = null; return; }
    paint();
    const tables = await import("./ratings.js");
    try { upto = Math.min(await tables.readUpTo(book.id), count - 1); }
    catch (e) { console.warn("Volumes aren't set up yet:", e); return; }
    DB = tables;
    addSelect();
    paint();
    if (details.open) askMine();
  })().catch(e => console.warn("Volumes:", e));

  return { changed() {
    // marking the whole book as read, or taking that back, starts the count over
    if (upto && finished()) { upto = 0; DB.setReadUpTo(book.id, 0).catch(e => console.warn("Read up to volume:", e)); }
    paint();
  } };
}
