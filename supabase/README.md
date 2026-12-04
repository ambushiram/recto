# Supabase setup (recto 2.0a)

The site stays on GitHub Pages. Supabase stores accounts and what readers create.
`schema.sql` in this folder creates all tables and the rules for who may read or change what.

## One-time setup (about 10 minutes)

1. **Create the tables.** In your Supabase project: **SQL Editor** > **New query**. Open `supabase/schema.sql`
   in VS Code, copy everything, paste it in, and click **Run**. It should say "Success. No rows returned".
   Run it only once; a second run stops with "already exists" errors (harmless, nothing changes).
2. **Email sign-up.** **Authentication** > **Sign In / Providers** > **Email**: make sure it's enabled and
   **Confirm email** is on (people must click the link in their email before they can sign in).
3. **Website address.** **Authentication** > **URL Configuration**:
   - Site URL: `https://ambushiram.github.io/recto/`
   - Redirect URLs: add `https://ambushiram.github.io/recto/**` and `http://localhost:8000/**`
     (the second one is for testing on your own computer).
4. **Keys for the site.** **Project Settings** > **API**: copy the **Project URL** and the **anon / public**
   key and send them to Claude. Never share or commit the **service_role / secret** key.
5. **Data processing agreement.** Organization settings > legal documents (or supabase.com/legal/dpa).
   Needed before real users sign up.

## After your own account exists (2.0b)

Make yourself moderator: SQL Editor > New query > run (with your username):

```sql
update public.profiles set is_moderator = true where username = 'your_username';
```

Keeping sign-ups private until launch: **Authentication** > **Sign In / Providers** > turn off
**Allow new users to sign up** once you and your beta testers have accounts.

## Now and then

Ratings from new accounts count half until the account is 7 days old and has 10 ratings. Book scores
update whenever someone rates that book; to bring every book up to date (e.g. weekly), run:

```sql
select public.refresh_all_book_stats();
```

## What's in the database

| Table | One row is |
| --- | --- |
| profiles | one account: username (fixed), settings, moderator/ban fields |
| ratings | one reader's rating of one book, 1-10 = 0.5-5 stars |
| reviews | one review (200-10,000 characters, one per reader and book) |
| review_votes | one up or down vote on a review |
| comments | one comment in a book's comment box (20 a day per reader) |
| favourites | one of a reader's 5 favourite books |
| reports | one report about a book, review, comment or profile |
| moderation_log | one action a moderator took |
| book_stats | rating count, weighted average and score per book, kept up to date automatically |

Book ids are the permanent ids from `books.json`.
