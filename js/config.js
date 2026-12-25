// config.js - site settings you may want to change without touching page code.

// Report form (Google Forms). Until this is filled in, book, series and author pages show no report link to signed-out visitors.
// How to fill it in:
//   1. In your form, click the three dots (top right) > "Get pre-filled link".
//   2. Type BOOK into the "Book" question, click "Get link", then "Copy link".
//   3. Paste the link between the quotes below.
// The site replaces BOOK with what the page is about (a book, series or author, with its id).
export const REPORT_FORM_LINK = "https://docs.google.com/forms/d/e/1FAIpQLScrQ2IIhjvTKjDphxqy9zW37vb4Ite1tdbWOt3gBVaDzZ30qg/viewform?usp=pp_url&entry.387207668=BOOK";

// Supabase (accounts and everything readers create, from version 2.0).
// The publishable key is meant to be public: what it may do is limited by the database's
// security rules (supabase/schema.sql). The secret key never goes here.
export const SUPABASE_URL = "https://nmvzfqxnhmliulusadbi.supabase.co";
export const SUPABASE_KEY = "sb_publishable_3ulAlf-_JBzuDMPdQyvNwA_oxQmK9Nc";

// The closed beta: the invite link to the testers' Discord server (https://discord.gg/...).
// The welcome note testers see links to it; while this is empty it leaves the Discord line out.
export const DISCORD_INVITE = "https://discord.gg/YhrNxCp6h";
