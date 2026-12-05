# recto: project brief

Read this before working on recto. It records what the site is, every decision made so far and why, how the code and data fit together, and what's still open. Keep it up to date when something changes.

Live site: https://ambushiram.github.io/recto/ · Repo: github.com/ambushiram/recto
Owner: Iram (solo project, also a CV piece). Works on Windows, VS Code, PowerShell terminal.

---

## 1. What recto is

recto is an alternative to the larger, more established book sites. Its focus is on complex, deep and thought-provoking books rather than on whatever is currently most popular. The community it aims for will most likely be small, but dedicated, mature and respectful. Many features are meant to help books that are less popular but still great find readers (recommendations now; charts once ratings exist).

It began as "RYM for books", but **never name-drop other sites** on the site itself (RYM, Goodreads, AOTY, Letterboxd, etc.).

### Writing rules for site copy
- Plain and factual. **No slogans**, no punchy taglines, no "X, not Y" framing.
  Example: not "no follower counts, no avatars, nothing to perform" but "minimalistic profiles with no avatars or follower counts".
- No AI-written "personality". Dry and informative is the house style.
- Recommendation explanations are **dry term lists** (e.g. "Dark academia · High momentum · Low rigor"), never generated sentences, except the one-line taste summary on the recommend page.

---

## 2. Versions and roadmap

Version scheme: major.minor. Major = a change in what the product is; minor = added features.

- **1.0:** 349-book catalogue, reading profiles, genre tree, recommendations, browse filters, lists, series and author pages, about and roadmap pages.
- **1.1 (current, done 4 Dec 2026):** short descriptions for every series (68) and genre (175); genre pages to browse the tree.
- **2.0:** accounts; weighted ratings (scale decided: 0.5-5 stars in half steps); reviews (with requirements) and comments (looser); minimalistic profiles (username, ratings, reviews, 5 favourites; no avatar, bio, followers or friends).
- **2.1:** charts sortable by year, genre, popularity, rating.
- **2.2:** voting on genres and reading profiles (replacing the LLM scores over time); readers can suggest missing books, moderated before going live.
- **3.0:** manga, light novels and visual novels (see content policy).

The roadmap page (`docs/roadmap.html`) shows this list in plain language. `ROADMAP.md` holds the same plan in more technical detail.

---

## 2b. Content policy (decided)

One rule for every medium (books now; manga, light novels and visual novels later):

> recto doesn't include works whose only purpose is sexual arousal. Works with sexual content are included when there's more to them (story, characters, ideas), and they are labeled "Contains explicit sexual content". No work that presents minors in a sexual way meant to arouse, in text or images. Works that depict abuse as abuse (e.g. *Lolita*) are a different matter.

- Test for borderline cases: would the work still be a story with the sexual content removed? Romance/"spicy" books, *Fifty Shades*, story-first VNs: yes → included. Pure erotica, nukige, hentai: no → excluded.
- No explicit images anywhere on the site; covers are checked one by one.
- Content labels appear on the work's page **and** on recommendation rows.
- In 2.0, the minors rule also applies to what users write: reviews/comments dwelling on sexual content involving minors are removed, with bans.
- Borderline titles are decided one by one and recorded in the decisions log below, with the reason.

### Visual novels (3.0, decided)
- All visual novels are included, including RPG/strategy hybrids (e.g. Rance). No case-by-case "is it a real VN" research.
- VNs get a **gameplay** field (none / light / heavy) filled in automatically by the scorer; shown on the page ("Visual novel · heavy gameplay") and usable as a filter.
- No personal "hide VNs" setting. Filtering exists only in the general charts. Cross-medium recommendations (e.g. *Crime and Punishment* → *Saya no Uta*) are intended.

### Decisions log
| Work | Decision | Reason |
|---|---|---|
| *Saya no Uta* (VN) | Included | Story-first, not a nukige, one of the best-known VNs. Deliberate call under the minors rule (Saya appears as a young girl; she isn't human). |
| *Metamorphosis* (ShindoL, manga) | Excluded | Hentai; the story mostly exists as setup for sex scenes and ends in misery for its own sake; explicit depiction of a high-school student. |

### Mission wording for later (3.0)
"recto is a site for finding and discussing works you read: books, manga, light novels and visual novels." Until then the site says "books".

---

## 3. Repository layout

```
data/
  books.csv        master catalogue: title, author, series, series_number, form  (one line per book)
  genres.json      genre tree (175 nodes: id, name, parent), allowed forms, fiction<->nonfiction genre links
  scoring-rubric.md  the prompt used to score books (metrics, anchors, tag list, output schema)
  description-guide.md  the prompt for genre/series descriptions (house style, length rules)
  genre_descriptions.json   { genre id: {name, text} }      (from describe.py, editable by hand)
  series_descriptions.json  { series slug: {name, text} }   (from describe.py, editable by hand)
  books.json       scored books (generated/validated; see schema below)
  series.json      generated by validate.py from books.csv + books.json
  covers.json      { book id: cover image url }   (Open Library)
  colors.json      { book id: "#rrggbb" }         (most noticeable cover colour)
  lists.json       10 curated lists, books referenced by slug
  start.json       Start here page: 'shelf' (24 shown by default, in order) and 'pool' (78 the quiz picks from), by slug; unscored ones are skipped
  featured.json    5 front-page books with written reviews, referenced by slug
  batches/         book lists waiting to be scored (from make_batches.py)
  incoming/        scored answers waiting to be added (add_scores.py moves them to incoming/done/)
scripts/
  common.py        shared helpers (make_slug, book_slug, load/save json, load_catalog)
  claude_api.py    the only file that talks to the Claude API (key, caching, cost count, parallel runs)
  score_books.py   scores unscored books from books.csv, one per request, checked + retried; --batch/--collect for half price
  compare_models.py  re-scores 30 known books with a given model and compares with books.json
  describe.py      writes genre/series descriptions, one per request, checked + retried
  validate.py      checks books.json, assigns ids, builds series.json, copies data into docs/data/
  make_batches.py  writes unscored books into data/batches/ (manual fallback; score_books.py replaces it)
  add_scores.py    appends scored JSON from data/incoming/ to books.json
  fetch_covers.py  finds covers on Open Library: English editions whose title matches, modern (ISBN) first; `--redo <id>` re-fetches one
  fetch_colors.py  picks each cover's dominant colour (needs: pip install pillow truststore)
supabase/
  schema.sql       the whole 2.0 database: 9 tables, row-level security rules, triggers (paste into SQL Editor once)
  README.md        Supabase setup steps (auth settings, redirect URLs, moderator, refresh)
docs/              the website (GitHub Pages serves this folder)
  fonts/           Atkinson Hyperlegible Next, self-hosted (fonts.css + woff2, OFL licence); no Google Fonts
  index.html browse.html recommend.html book.html series.html series-all.html
  author.html lists.html list.html roadmap.html about.html genres.html genre.html 404.html style.css
  js/engine.js     all recommendation logic (no page code)
  js/data.js       loads data/*.json once, prepares it for the engine
  js/layout.js     shared header: wordmark, top nav, site search, phone menu
  js/ui.js         small HTML helpers (rows, tiles, covers, urls, escaping)
  js/config.js     site settings (report form link, Supabase URL + publishable key)
  js/auth.js       accounts: Supabase client (supabase-js 2.120 from jsDelivr), sign-up/in/out, reset, settings, delete
  account.html     sign in / create account / forgot password / new password / settings (?mode=signup|forgot|newpassword|confirmed)
  profile.html     profile.html?u=username. Desktop: left = 5 favourites (titles centred) then 5 recent reviews (or "x hasn't reviewed anything yet"); right = rating distribution (10 bars) then 10 most recent ratings (small cover, title, author, stars, date). Phone order: favourites (sideways strip), ratings, reviews.
  js/ratings.js    ratings: book score text, your rating, half-star widget, read-only stars
  js/start.js      Start here: loads start.json, the 4-question quiz (mood, world, darkness, length) and its scoring
  js/moderation.js report dialog (reviews, chat messages, profiles, book pages) and the moderator's tools (open cases, hide, dismiss, suspend, reset username, log)
  js/reviews.js    reviews (ranked by net votes + a head start fading over 3 days), votes, review requirements, comments, moderator hide/show (logged)
  js/genres.js     genre tree helpers (parents, sub-genres, books in a genre)
  data/            copies of the data files (validate.py writes these; the site only sees docs/)
README.md, ROADMAP.md, CLAUDE.md (this file), .gitignore (__pycache__/, api_key.txt)
api_key.txt        Claude API key, one line; NEVER committed (in .gitignore)
```

### Everyday commands (run from the project folder)
```
python scripts/validate.py                       # after any data change
python -m http.server 8000 --directory docs      # view locally at http://localhost:8000
git add .  /  git commit -m "..."  /  git push   # push = goes live in 1-2 minutes
```
Adding books: add lines to books.csv → `score_books.py --batch` (half price, Batch API; `--dry-run` first shows count and cost) → hours later `score_books.py --collect` (checks answers, retries failures live) → `add_scores.py` → `validate.py` → `fetch_covers.py` → `fetch_colors.py` → push. Without `--batch` it scores immediately at full price. Failures land in data/incoming/failed.txt; sent-but-uncollected batches are tracked in data/api_batches/ (git-ignored).
Model for new books: Sonnet 5.5 via batch (decided 4 Dec 2026 after `compare_models.py`: vs existing scores Sonnet differed 5.0 points on average, Haiku 6.7 with prescriptiveness off by 15.7 and more failed answers). Catalogue target before 2.0 launch: 2,500 books, built area by area in a separate chat (quota table and prompt agreed 4 Dec).
Descriptions: `describe.py genres` / `describe.py series` (`--limit`, `--redo <id>`, `--dry-run`) → read them → `validate.py` → push.
API scripts need `pip install anthropic` and api_key.txt. Default model claude-sonnet-5-5 (`--model` to change). Stopping (Ctrl+C, no credit) loses nothing; rerun the same command to continue.

---

## 4. Data model

### Identity
- **id**: permanent number, assigned by validate.py, never changes (future ratings/reviews attach to it).
- **slug**: `make_slug(title) + "__" + make_slug(author)`, e.g. `the_stranger__albert_camus`. Used to match books.csv ↔ books.json, detect duplicates, and reference books from lists.json / featured.json.
- Series also get permanent number ids and a slug. Every series with ≥1 scored book gets a page, even with one volume.
- **Series and form always come from books.csv**, never from the AI. Form `choose` in books.csv (used for 9 nonfiction books) lets the scorer pick.

### books.json record
`id, slug, title, author, year (negative = BCE), form, series_id, series_position, tagline, primary[1-3], influence[0-3], metrics{13}, confidence (high/medium/low), note`

### Forms
novel, novella, short_stories, poetry, play, essays, life_writing, treatise, narrative_nonfiction, picture_book, scripture.

### Genres
- One shared pool for **primary** genres and **influences**. "Influence" means *a minor presence of that genre in the book*, NOT which authors influenced it.
- Tree: up to 3 levels, 21 roots. Fiction is deep; nonfiction is deliberately shallow (philosophy has only 6 nodes, no node per school), because the site is mainly about novels.
- Added for the Goodreads-side catalogue: domestic thriller, dark romance, sports romance, book-club fiction.
- Tag the deepest fitting node; never tag a parent together with its child (validate.py strips it).
- **Genre links** connect nonfiction schools to the fiction that explores them (existentialism ↔ existentialist fiction, absurdism ↔ absurdist fiction, etc.), so novels can lead to philosophy.
- No IDF weighting (decided against); the tree's parent decay does that job.

### Metrics (0-100, multiples of 5)
Core (always scored): momentum, prose_density, structural_complexity, abstraction, interiority, tone (0 hopeful – 100 bleak), emotional_intensity, humor, scope.
Conditional (`null` only when meaningless): plot_vs_character (null without narrative), moral_ambiguity, prescriptiveness (for fiction only when it clearly argues a position), rigor (null for fiction/poetry).
Metric scores are **never shown to users** (book pages don't display them); they only drive matching and the "traits" shown on the front page and in term lists.

### Scoring
- Done with Claude from `data/scoring-rubric.md` (fixed anchors: The Hunger Games, Crime and Punishment, Ulysses, Pride and Prejudice, Meditations, One Hundred Years of Solitude, The Road).
- Decision: **one Claude pass per book is enough**; accuracy isn't the goal of the demo, and future community voting will correct scores. Pilot evidence: two independent Claude runs agreed within 2.4 points on average; two different models differed by 7.3.
- Known risk: scoring many books in one message, or in a very long chat, causes drift (later items get less care, titles get altered). Solved by `score_books.py`: one book per request with the full rubric each time (rubric kept in the prompt cache), the same checks as validate.py, exact title/author match, up to 3 tries with the problems fed back, metrics rounded to multiples of 5. Rough cost with Sonnet 5.5 (standard, not batch): about half a cent per book, so ~$50 per 10,000. `--dry-run` prints an estimate. Prices (Dec 2026): Sonnet 5.5 $2 in / $10 out per million tokens, cache reads $0.10; check platform.claude.com.

---

## 5. Recommendation engine (docs/js/engine.js)

**Similarity of two books** = 0.5 × metric similarity + 0.5 × genre similarity.
- Metric similarity: mean absolute difference over metrics both books have, then rescaled so raw closeness ≤ 0.6 counts as 0 (otherwise every pair looks ~74% similar).
- Genre similarity: cosine similarity of weighted tag vectors. Primary = 1.0, influence = 0.4; each parent level inherits half (decay 0.5); linked genres get half weight.
- **Form and era are deliberately NOT used** (tried and removed: 88% of the catalogue is novels, and form-matching would block the novel → philosophy bridges; era is too weak a signal).

**Recommending from the user's picks**
1. Group picks by taste (average-linkage clustering). Two groups merge if similarity ≥ 0.4, **or** if together they share ≥1 specific (non-root) genre and ≥4 shared things in total (genres + traits). The second rule exists so "Animal Farm + 1984" isn't split while common ground lists 5 shared traits.
2. Candidates exclude picked books, later volumes of any series, and series the user already picked from. A series is only ever recommended through its first volume.
3. **One taste:** 5 recommendations, a one-sentence taste summary ("Your picks are all bleak, introspective and morally grey. They share existentialist fiction."), and up to 2 **"If you're feeling adventurous"** picks from the other side of the fiction/nonfiction line (genre-linked ones first; none if no decent match).
4. **Several tastes:** a notice that the picks point in different directions, 2 recommendations per group (tabs on phones), each group's "In common" line, then **common ground** (only if the picks share ≥2 things). **No adventurous section** in this case.
5. Each recommendation shows up to 5 shared terms: shared specific genres first, then traits where all books are within 20 points and clearly high (≥65) or low (≤35).

Book pages show 8 similar books from outside the book's series. Series pages show similar series (compared by the average of their volumes) and similar books.

---

## 6. Design

Decided after several rounds; keep it consistent.
- **Colours:** reading-room green background `#12201a`, panels `#172a21`/`#1e3529`, lines `#2b4537`, warm off-white text `#e4dfd1`, muted `#9aa799`, brass links/accent `#d8b562`. Dark only.
- **Book pages:** the top half (cover, title, info table, synopsis) is tinted with the cover's dominant colour (from colors.json), blended into the green so text stays readable; the rest of the page stays green.
- **Fonts:** Atkinson Hyperlegible Next for everything; the lowercase "recto" wordmark and front-page headline in Georgia (bold serif).
- **Shapes:** square corners, thin rules between rows, genres as plain text links (no tag boxes).
- **Layout:** top horizontal navigation (Home, Browse, Recommend, Lists, Series, Roadmap, About) with site search on the right. Pages are dense and should fit one laptop screen (two at most). Book page = RYM-like key/value info table next to the cover.
- **Front page** may be a bit flashier and more welcoming: a daily-shuffled wall of covers with "Welcome to recto" and the "In the mood for…" links, 5 featured reviews (different reviewer voices), and 2 list strips.
- **Phone:** same content rearranged, nothing removed. A Menu button opens a side panel (no sideways-scrolling nav); search full width; recommendation groups become tabs; cover strips scroll sideways.
- **Recommend page:** its own "Add a book you liked…" field with the Recommend button next to it, separate from the site search. Enter in an empty field = Recommend.
- **Rejected looks** (don't reintroduce): warm cream/serif "elegant" style; pure black; purple or deep blue (RYM's colours); monospace text, uppercase spaced labels, tag boxes and stat tiles ("coding-course look"); left sidebar navigation; Verdana and fonts strongly tied to big sites.

---

## 7. Open items

**Status as of 4 Dec 2026:** all 349 books scored and validated (252 high / 91 medium / 6 low confidence), 349 covers, 349 cover colours, 68 series, roadmap and About pages live. API scripts (score_books.py, describe.py) written and tested offline with a fake API; first real run pending (needs Iram's API key).

**Goal:** ~10k entries (books now, manga etc. after 3.0). At that size check: browser load time of books.json, the engine comparing every book on each request, and Open Library cover coverage.

**For 1.1**
- Descriptions written (describe.py) and live. Genre pages done. genres.html: main genres in two columns (Fiction / Nonfiction, each A-Z), one row each with a representative cover, book count and the description's first sentence; an arrow opens its sub-genres (A-Z, nested). Fiction/nonfiction split and the covers live in genres.json (nonfiction_groups, group_books by book slug). genre.html?id=: three columns (stack of 3 overlapping covers | breadcrumb, title, description, counts | sub-genres list, first 6 then "Show all"), then books with it as a main genre, then as an influence. Sub-genres are A-Z everywhere. Genre links across the site go to genre pages; Browse keeps its genre filter. Series pages show their description.
- Covers spot-check done 4 Dec: 56 replaced (study guides, foreign-language editions, a placeholder, a broken image, a single Dante cantica, plain cloth bindings). Fix future wrong ones by editing data/covers.json (fetch_covers.py never overwrites entries), then delete that book's line from colors.json and run fetch_colors.py.

**Small polish ideas**
- Styled 404 page: done (docs/404.html; `<base href="/recto/">` keeps links working at any depth).
- Favicon: done (docs/favicon.svg, favicon-32.png, apple-touch-icon.png; Iram's open-book design, option A: green covers, black pages, light "o" on the right page).
- Link-preview image: done (docs/preview.jpg, 1200x630, wall of 27 covers + "recto" in Georgia + "Books, reading profiles and recommendations"). Every page has the icon and og:/twitter: tags in its head.
- Report link on book pages: built ("Report a problem with this page" under the tagline). Opens Iram's Google Form with the book prefilled; the form link goes in docs/js/config.js (REPORT_FORM_LINK, with BOOK as placeholder). Hidden while empty. Iram fixes reports by hand. Moves into recto itself in 2.0.
- Front-page featured reviews: labelled "Sample reviews, written by recto's creator until accounts and reader reviews exist" (names kept). Replace with real reviews in 2.0.
- Real-phone test: done by Iram, nothing broken.
- Post the site where interested readers are and collect feedback. Decided: only once accounts exist (2.0), not before.

**2.0a status (4 Dec 2026):** Supabase project created by Iram (Frankfurt). supabase/schema.sql written and tested on a local Postgres with a Supabase-like stub (30 checks: sign-up, usernames, ratings + weighted score, hidden ratings, review requirements, votes, reports, bans, comment limit, favourites, account deletion). Font self-hosted. Done 4 Dec: schema.sql run in Supabase (project nmvzfqxnhmliulusadbi, Frankfurt), confirm email on, redirect URLs set; checked from outside (tables exist, anon writes refused).

**2.0b status (4 Dec 2026):** accounts and profiles built: header "Sign in"/username link (loaded separately so the site works if Supabase is down), account.html (sign-up with live username check, sign-in, password reset, settings with privacy toggles, change password, sign out, delete account), profile.html with 5 favourites. Tested with a fake Supabase client in headless Chrome (all flows); real-email test by Iram pending. Sign-ups are open but the site isn't advertised; turn them off in Supabase if spam appears. Real-email test passed (Iram's account "ifh", moderator, 5 favourites).

**2.0c status (4 Dec 2026):** ratings built. Book pages: "Rating" row (score from book_stats, shown from 5 ratings, else "Not enough ratings yet (n so far)") and "Your rating" row (half-star widget, Remove; "Sign in to rate" when signed out); both load separately so the page works without Supabase. Profiles: rating distribution (10 bars) + rated books with stars, best first; "keeps their ratings private" when hidden. Tested with the fake Supabase client. Next: 2.0d reviews, votes, comment box.

**2.0d status (4 Dec 2026):** built. Book pages (below Similar books): Reviews (write/edit/delete own; rules note; 200-character minimum with counter; spoiler box hides text behind a click; reviewer's public rating shown; up/down votes with the agreed note, click again to take back, not on own; net score only; moderators can Hide/Show again, logged) and the comment box, called Chat: a narrow column right of the reviews (3/4 reviews, 1/4 chat; below the reviews on phones), Twitch-chat style one-liners, newest at the top, Enter sends, 500 characters in the page (the database allows 1500), spoilers blurred until clicked, delete own, moderators hide, refreshes every 30 seconds while the page is visible. Requirements are enforced by the database; the page explains what's missing ("once your account is 3 days old ... and you've rated 5 books"). Profile: taste line from engine.readerTaste ("Rates bleak, serious and opinionated books highest. Most-liked genres: ..."; needs 5 ratings) and profile.html?u=x&view=ratings (all ratings, sortable by recent/highest/lowest/title/year). Tested with the fake client. Next: 2.0e moderation (report links, moderator page), then the launch gate.

**Recommend / Start here update (4 Dec 2026):**
- Recommend page split in two: left = the old "books you liked" tool (groups are always tabs now), right = **For you** (engine.forYou): from all the reader's ratings, liked = above their own average (top 20), disliked books push similar ones down, liked books clustered into up to 3 tastes, 12 picks with "Because you liked A, B and C". Not editable. Needs 5 ratings (FOR_YOU_MIN); below that a "Rate N more" panel with progress dots and the first unrated books of the Start here shelf to rate in place; signed out = invitation.
- **Start here** page (start.html, nav after Home; front-page hero says "New to reading? Start here."): hand-picked pool of acclaimed but approachable books (data/start.json, validate copies it and warns about unscored slugs), optional chip quiz that re-picks 12 live, default shelf of 24 with taglines.
- Book page: "On lists" replaced by **Traits**, the 4 metrics where the book is furthest from the catalogue average in standard deviations (engine.bookTraits; low prescriptiveness/rigor never shown), each with a tiny 0-100 meter.
- Front page "From the shelves" renamed "Featured reviews".
- Title and author sit closer under covers everywhere (strips and grids), left-aligned.
- Profile top is tinted with a left-to-right gradient of the favourites' cover colours (colors.json), fading into the page.
- Community challenges: agreed for after launch, once there are users. "Rated during the month = read", no leaderboards, a profile badge on completion, monthly, created only by Iram, built on lists or genres. No reading shelves for now.

**API scripts (done, see section 3)**
Possible later: Batch API mode (half price, results within 24h) once runs reach thousands of books.

---

## 8. Notes for 2.0 and later (agreed ideas)

**Full 2.0 plan (decisions, data model, build order):** https://claude.ai/artifact/UrS2t9Lax2tRc81ubsZ3Ny
Decided 4 Dec 2026, summary:
- Backend Supabase (free plan, EU/Frankfurt region); book data stays in the repo, Supabase only holds what users create.
- Email + password login only; verified email before posting; usernames fixed; account deletion removes everything.
- Ratings 0.5-5 stars (stored 1-10), Bayesian weighted score (m = 10 to start), new accounts weigh half, shown from 5 ratings. Ratings public on profiles by default, can be hidden (still counted).
- Reviews: account 3+ days old, 5+ ratings, 200-10,000 characters, rating optional, spoiler box. Up/downvotes on reviews (one per user, not own) with the note "upvote interesting, thought-provoking reviews; downvote badly made, off-topic or offensive ones, not for whether you agree"; sorted by votes with a short boost for new reviews; net score only.
- No comments on reviews (avoids user-centric drama). Instead a flat comment box per book page: newest first, no replies, no likes, 20/day.
- Moderation: reports inside recto, private moderator page, moderation log; later an AI pre-screen of new reviews/comments (hides only clear violations, never bans).
- Readers like you (right after 2.0): taste profile from ratings (books weighted by rating minus the user's own average), match = 50% profile similarity + 50% rating agreement on shared books (5+). Private list of up to 10 matches, mutual; "show me to similar readers" on by default, can be switched off.
- Build order: 2.0a foundations (Supabase, tables, security rules, self-hosted fonts) -> 2.0b accounts/profiles -> 2.0c ratings -> 2.0d reviews, votes, comment box -> 2.0e moderation -> launch gate (Impressum + privacy policy, phone test, then post the site). Impressum address decided close to launch.

- Rating scale: 0.5-5 stars in half steps (decided 4 Dec 2026).
- Ratings: Bayesian average so few votes can't dominate; new or suspicious accounts weigh less; exact weights not published.
- Reviews: minimum length (~200 characters), a rating attached, some account history first; rules shown above the review box. Comments: account + rate limits only.
- Moderation ladder: automatic de-weighting → reports → removal + warning → suspension → ban; keep a moderation log.
- Accounts: verified email, usernames can't be changed, accounts can be deleted (GDPR). Email bans alone don't stop repeat abusers; rely on friction for new accounts.
- Backend: something like Supabase (auth + database, free tier). LLM scores become a "seed" layer that loses weight as votes accumulate.
- Legal before launching accounts (Germany): privacy policy and Impressum.
- Money: no ads; maybe an optional supporter subscription later.
- Copying RYM's general approach is fine; never copy its code, graphics, text or name.
- Manga/light novels (3.0): one entry per series, not per volume; prose_density may be null; new genre branches (shōnen/seinen are audiences, isekai etc.); covers from another source than Open Library. Series pages list **story arcs** (with volume ranges) that readers can like; arcs get a star when liked clearly more than their neighbours (to avoid early-volume bias); optional "read up to volume X".

---

- Phone app (decided as a plan, 4 Dec 2026): step 1 after 2.0 is a PWA (web manifest + service worker, so the site installs to the home screen and opens full screen; no app stores). Step 2, only if users ask for it: wrap the site into store apps with something like Capacitor (Apple yearly fee, Google one-time fee, store review).

## 9. Working with Iram

- Explain things plainly; he's learning as he goes and wants to understand what each piece does.
- Prefer finished files (or one zip) he can drop in, plus the exact commands to run. When he's short on energy, keep his part to unzip → command → push.
- He decides on design and wording; offer concrete options or a preview rather than describing.
- Disagree when something is a bad idea, with the reason, then let him decide.
- Test changes before handing them over.

**Speed, Browse and 2.0e moderation (5 Dec 2026):**
- validate.py writes the site's docs/data/books.json without `note` and `confidence` and without line breaks (2 MB -> 1.2 MB, 370 -> 257 KB as sent). data/books.json keeps everything.
- Browse shows 99 books per page (11 rows of 9) with a pager; page and filters live in the address (`browse.html?g=literary_and_realist_fiction,war:main,psychological_fiction:inf,-memoir_and_autobiography&page=2`; old `?genre=x` links still work). Genre rules: Has / Has as a main genre / Has as an influence / Leave out; all rules must hold; a genre counts with all its sub-genres.
- Genre pages show 27 main-genre books and 18 influence books, a different mix each day (books with covers first), with "See all N in Browse" buttons opening Browse pre-filtered. (Before: Browse built 1,970 covers at once, a big genre page 1,607.)
- 2.0e: Report buttons on reviews, chat messages (hover) and profiles for signed-in readers; book pages use the in-site report box when signed in and the Google Form otherwise. Reasons per type in moderation.js. mod.html (linked from Settings for moderators, not in the nav): open reports grouped per reported thing (most reported first) with Hide it / Fixed it / Suspend 7 days / Reset username / Dismiss; Closed and Log tabs. Moderators also get suspend / lift / reset-username tools on profiles. Every action goes into moderation_log. supabase/update-2.0e.sql (run once) lets moderators change usernames; schema.sql has the same change.

