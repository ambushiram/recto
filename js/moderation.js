// moderation.js - reporting reviews, comments, profiles and book pages, and the moderator's tools.
// Anyone signed in can report (up to 30 a day, checked by the database), and visitors can report what readers
// wrote (supabase/update-visitor-reports.sql); only moderators can read reports.

import { supabase, myProfile } from "./auth.js";
import { esc } from "./ui.js";

const check = ({ data, error }) => { if (error) throw error; return data; };

// username, ban date and join date of some readers; the database answers only moderators
export const profileStatus = async ids => check(await supabase.rpc("profile_status", { ids }));

export const REASONS = {
  review:  ["Spam", "Offensive or hateful", "Illegal content", "Spoilers without a warning", "Not about the book", "Belongs in Comments", "Other"],
  comment: ["Spam", "Offensive or hateful", "Illegal content", "Spoilers without a warning", "Other"],
  profile: ["Offensive username", "Spam account", "Illegal content", "Other"],
  book:    ["Wrong cover", "Wrong details or description", "Duplicate book", "Other"],
  series:  ["Wrong or missing volumes", "Wrong order", "Wrong details or description", "Other"],
  author:  ["Wrong or missing books", "Wrong name or details", "Two authors on one page", "Other"],
  list:    ["Spam", "Offensive or hateful", "Illegal content", "Offensive title or description", "Other"],
  list_comment: ["Spam", "Offensive or hateful", "Illegal content", "Spoilers", "Other"],
};
const WHAT = { review: "review", comment: "comment", profile: "profile", book: "book page", series: "series page", author: "author page", list: "list", list_comment: "comment" };
// what each reportable thing is stored in (for loading and hiding)
const TABLE = { review: "reviews", comment: "comments", list: "reader_lists", list_comment: "list_comments" };

export async function fileReport(type, id, reason, note) {
  const me = await myProfile();
  if (!me) {
    const { error } = await supabase.rpc("report_as_visitor", { kind: type, target: String(id), why: reason, details: note.trim() });
    if (error) throw new Error(/could not find the function/i.test(error.message) ? "Sign in to report." : error.message);
    return;
  }
  const { error } = await supabase.from("reports").insert({
    reporter: me.id, target_type: type, target_id: String(id), reason, note: note.trim() || null,
  });
  if (error) {
    if (error.code === "23514" && (type === "series" || type === "author")) throw new Error("Reports about series and authors can't be sent yet. Please try again in a few days.");
    if (/row-level security|violates/i.test(error.message)) throw new Error("You've sent a lot of reports today. Try again tomorrow.");
    throw error;
  }
}

// One small dialog, reused for every report button on the page.
// label: what's being reported, e.g. "Review by reader_b"
export function openReport(type, id, label) {
  let dialog = document.getElementById("report-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "report-dialog";
    dialog.className = "report-dialog";
    document.body.append(dialog);
  }
  dialog.innerHTML = `<form method="dialog" class="report-form">
      <h2>Report this ${WHAT[type]}</h2>
      <p class="muted">${esc(label)}</p>
      <fieldset><legend>What's wrong?</legend>
        ${REASONS[type].map((r, i) => `<label><input type="radio" name="reason" value="${esc(r)}" ${i ? "" : "required"}> ${esc(r)}</label>`).join("")}
      </fieldset>
      <label class="note-label">Anything else a moderator should know? <span class="muted">(optional)</span>
        <textarea class="field" name="note" rows="3" maxlength="1000"></textarea></label>
      <p class="out" aria-live="polite"></p>
      <div class="report-buttons">
        <button class="button" type="submit" value="send">Send report</button>
        <button class="button plain" type="button" data-close>Cancel</button>
      </div>
    </form>`;
  const form = dialog.querySelector("form");
  const out = form.querySelector(".out");
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try {
      await fileReport(type, id, form.reason.value, form.note.value);
      form.innerHTML = `<h2>Thanks</h2><p>A moderator will take a look.</p>
        <div class="report-buttons"><button class="button" type="button" data-close>Close</button></div>`;
      form.querySelector("[data-close]").addEventListener("click", () => dialog.close());
    } catch (error) {
      out.textContent = error.message || "The report couldn't be sent.";
      button.disabled = false;
    }
  });
  dialog.showModal();
}

// ---------- for moderators ----------

const log = async (action, type, id, reason = "") => {
  const me = await myProfile();
  check(await supabase.from("moderation_log").insert({ moderator: me.id, action, target_type: type, target_id: String(id), reason }));
};

// open reports, grouped by what they're about, with that thing loaded
export async function openCases() {
  const reports = check(await supabase.from("reports").select("*").eq("status", "open").order("created_at", { ascending: true }));
  const cases = new Map();
  for (const r of reports) {
    const key = `${r.target_type}:${r.target_id}`;
    if (!cases.has(key)) cases.set(key, { type: r.target_type, id: r.target_id, reports: [] });
    cases.get(key).reports.push(r);
  }
  const list = [...cases.values()];
  const ids = type => list.filter(c => c.type === type).map(c => Number(c.id) || c.id);
  const loaded = await Promise.all(Object.entries(TABLE).map(async ([type, table]) =>
    ids(type).length ? (await supabase.from(table).select("*").in("id", ids(type)).then(check)).map(r => [`${type}:${r.id}`, r]) : []));
  const content = new Map(loaded.flat());
  const people = new Set(reports.map(r => r.reporter));
  for (const c of list) {
    c.target = content.get(`${c.type}:${c.id}`) || null;
    if (c.target) people.add(c.target.user_id);
    if (c.type === "profile") people.add(c.id);
  }
  const profiles = people.size
    ? await profileStatus([...people].filter(Boolean))
    : [];
  const byId = Object.fromEntries(profiles.map(p => [p.id, p]));
  for (const c of list) {
    c.author = c.type === "profile" ? byId[c.id] || null : c.target ? byId[c.target.user_id] || null : null;
    for (const r of c.reports) r.reporterName = r.from_visitor ? "a visitor" : byId[r.reporter]?.username || "deleted";
  }
  // most reported first, then oldest
  return list.sort((a, b) => b.reports.length - a.reports.length || a.reports[0].created_at.localeCompare(b.reports[0].created_at));
}

export async function closeCase(c, status, action) {
  check(await supabase.from("reports").update({ status }).eq("target_type", c.type).eq("target_id", String(c.id)).eq("status", "open"));
  await log(action, c.type, c.id, [...new Set(c.reports.map(r => r.reason))].join(", "));
}

export async function hideContent(c) {
  check(await supabase.from(TABLE[c.type]).update({ hidden: true }).eq("id", Number(c.id)));
  await closeCase(c, "done", "hide");
}

export async function suspend(userId, days, reason = "") {
  const until = days ? new Date(Date.now() + days * 864e5).toISOString() : null;
  check(await supabase.from("profiles").update({ banned_until: until }).eq("id", userId));
  await log(days ? `suspend ${days} days` : "lift suspension", "profile", userId, reason);
}

export async function resetUsername(userId) {
  const name = "user_" + userId.replace(/-/g, "").slice(0, 8);
  check(await supabase.from("profiles").update({ username: name }).eq("id", userId));
  await log("reset username", "profile", userId, `now ${name}`);
  return name;
}

export async function recentLog(limit = 100) {
  const rows = check(await supabase.from("moderation_log").select("*").order("created_at", { ascending: false }).limit(limit));
  const ids = [...new Set(rows.map(r => r.moderator).filter(Boolean))];
  const names = ids.length ? Object.fromEntries(check(await supabase.from("profiles").select("id, username").in("id", ids)).map(p => [p.id, p.username])) : {};
  return rows.map(r => ({ ...r, moderatorName: names[r.moderator] || "deleted" }));
}

export async function closedReports(limit = 100) {
  return check(await supabase.from("reports").select("*").neq("status", "open").order("created_at", { ascending: false }).limit(limit));
}
