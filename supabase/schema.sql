-- recto 2.0 database: tables, security rules and automatic calculations.
-- Paste the whole file into Supabase: SQL Editor > New query > paste > Run. Run it once.
--
-- Book data stays in the repo (books.json). This database only holds what readers create.
-- Every table has row-level security (RLS): the rules below decide who may read or change
-- each row, so the public key in the site's code can't be misused.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  username        text not null check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  created_at      timestamptz not null default now(),
  ratings_public  boolean not null default true,   -- ratings shown on the profile
  similar_readers boolean not null default true,   -- "show me to readers with similar taste"
  trust_level     smallint not null default 0,
  banned_until    timestamptz,
  is_moderator    boolean not null default false
);
create unique index profiles_username_unique on public.profiles (lower(username));

create table public.ratings (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  book_id    integer not null check (book_id > 0),
  stars      smallint not null check (stars between 1 and 10),  -- half stars: 7 = 3.5 stars
  updated_at timestamptz not null default now(),
  primary key (user_id, book_id)
);
create index ratings_book on public.ratings (book_id);

create table public.reviews (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  book_id      integer not null check (book_id > 0),
  body         text not null check (char_length(body) between 200 and 10000),
  has_spoilers boolean not null default false,
  created_at   timestamptz not null default now(),
  edited_at    timestamptz,
  hidden       boolean not null default false,
  unique (user_id, book_id)
);
create index reviews_book on public.reviews (book_id);

create table public.review_votes (
  user_id   uuid not null references public.profiles(id) on delete cascade,
  review_id bigint not null references public.reviews(id) on delete cascade,
  value     smallint not null check (value in (-1, 1)),
  primary key (user_id, review_id)
);

create table public.comments (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  book_id      integer not null check (book_id > 0),
  body         text not null check (char_length(body) between 1 and 1500),
  has_spoilers boolean not null default false,
  created_at   timestamptz not null default now(),
  hidden       boolean not null default false
);
create index comments_book on public.comments (book_id, created_at desc);

create table public.favourites (
  user_id  uuid not null references public.profiles(id) on delete cascade,
  book_id  integer not null check (book_id > 0),
  position smallint not null check (position between 1 and 5),
  primary key (user_id, position),
  unique (user_id, book_id)
);

create table public.reports (
  id          bigint generated always as identity primary key,
  reporter    uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('book', 'review', 'comment', 'profile')),
  target_id   text not null check (char_length(target_id) <= 100),
  reason      text not null check (char_length(reason) between 1 and 50),
  note        text check (char_length(note) <= 1000),
  status      text not null default 'open' check (status in ('open', 'done', 'dismissed')),
  created_at  timestamptz not null default now()
);

create table public.moderation_log (
  id          bigint generated always as identity primary key,
  moderator   uuid references public.profiles(id) on delete set null,
  action      text not null,
  target_type text not null,
  target_id   text not null,
  reason      text,
  created_at  timestamptz not null default now()
);

create table public.book_stats (
  book_id        integer primary key,
  rating_count   integer not null default 0,
  weighted_count numeric not null default 0,
  average        numeric,      -- weighted average, in stars (0.5-5)
  score          numeric,      -- pulled towards the site average until the book has enough ratings
  updated_at     timestamptz not null default now()
);

-- net vote score per review; RLS of the underlying tables still applies
create view public.reviews_scored with (security_invoker = true) as
  select r.*, coalesce((select sum(v.value) from public.review_votes v where v.review_id = r.id), 0) as score
  from public.reviews r;

-- ---------------------------------------------------------------- helper functions

-- these read tables directly ("security definer") so the rules below can use them
create or replace function public.is_moderator() returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select is_moderator from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_active() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and (banned_until is null or banned_until < now()));
$$;

-- reviews need an account at least 3 days old with at least 5 ratings
create or replace function public.can_review() returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_active()
     and exists (select 1 from public.profiles where id = auth.uid() and created_at <= now() - interval '3 days')
     and (select count(*) from public.ratings where user_id = auth.uid()) >= 5;
$$;

-- under 20 comments in the last 24 hours
create or replace function public.can_comment() returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_active()
     and (select count(*) from public.comments
          where user_id = auth.uid() and created_at > now() - interval '1 day') < 20;
$$;

-- under 30 reports in the last 24 hours
create or replace function public.can_report() returns boolean
  language sql stable security definer set search_path = public as $$
  select public.is_active()
     and (select count(*) from public.reports
          where reporter = auth.uid() and created_at > now() - interval '1 day') < 30;
$$;

-- is a username still free? (the sign-up form asks before creating the account)
create or replace function public.username_available(name text) returns boolean
  language sql stable security definer set search_path = public as $$
  select name ~ '^[A-Za-z0-9_]{3,20}$'
     and not exists (select 1 from public.profiles where lower(username) = lower(name));
$$;

-- how much one reader's rating counts: banned 0, new (under 7 days or under 10 ratings) 0.5, else 1
create or replace function public.rating_weight(uid uuid) returns numeric
  language sql stable security definer set search_path = public as $$
  select case
    when p.banned_until is not null and p.banned_until > now() then 0
    when p.created_at > now() - interval '7 days'
      or (select count(*) from public.ratings r where r.user_id = uid) < 10 then 0.5
    else 1 end
  from public.profiles p where p.id = uid;
$$;

-- recalculates one book's figures; called automatically whenever a rating changes
create or replace function public.refresh_book_stats(book integer) returns void
  language plpgsql security definer set search_path = public as $$
declare
  m constant numeric := 10;           -- ratings needed before a book's own average counts fully
  n integer; v numeric; avg_stars numeric; site_avg numeric;
begin
  select count(*), sum(w), sum(stars * w) / nullif(sum(w), 0) / 2
    into n, v, avg_stars
    from (select stars, public.rating_weight(user_id) as w from public.ratings where book_id = book) x;
  select avg(stars) / 2 into site_avg from public.ratings;
  insert into public.book_stats (book_id, rating_count, weighted_count, average, score, updated_at)
  values (book, n, coalesce(v, 0), avg_stars,
          case when coalesce(v, 0) = 0 then null
               else (v / (v + m)) * avg_stars + (m / (v + m)) * site_avg end,
          now())
  on conflict (book_id) do update set
    rating_count = excluded.rating_count, weighted_count = excluded.weighted_count,
    average = excluded.average, score = excluded.score, updated_at = excluded.updated_at;
end;
$$;

-- recalculates every book; run now and then (account ages change how much ratings count)
create or replace function public.refresh_all_book_stats() returns void
  language plpgsql security definer set search_path = public as $$
declare b integer;
begin
  for b in select distinct book_id from public.ratings loop perform public.refresh_book_stats(b); end loop;
end;
$$;

-- deletes the signed-in account and everything it created (GDPR)
create or replace function public.delete_my_account() returns void
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from auth.users where id = auth.uid();  -- profile, ratings, reviews, comments... follow
end;
$$;

-- ---------------------------------------------------------------- automatic actions (triggers)

-- a new account gets its profile, with the username chosen at sign-up
create or replace function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  -- accounts made in the dashboard have no username yet: they get user_ + part of their id
  insert into public.profiles (id, username)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'username',
                           'user_' || substr(replace(new.id::text, '-', ''), 1, 8)));
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- usernames never change; only moderators (or you in the SQL editor) change trust, bans, roles
create or replace function public.protect_profile() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  -- usernames are fixed; only a moderator can replace an offensive one
  if new.username is distinct from old.username and auth.uid() is not null and not public.is_moderator() then
    raise exception 'usernames cannot be changed';
  end if;
  if auth.uid() is not null and not public.is_moderator() and (
       new.trust_level is distinct from old.trust_level or
       new.banned_until is distinct from old.banned_until or
       new.is_moderator is distinct from old.is_moderator or
       new.created_at is distinct from old.created_at) then
    raise exception 'only moderators can change that';
  end if;
  return new;
end;
$$;
create trigger protect_profile before update on public.profiles
  for each row execute function public.protect_profile();

-- ratings keep book_stats up to date and remember when they changed
create or replace function public.ratings_changed() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  perform public.refresh_book_stats(coalesce(new.book_id, old.book_id));
  if tg_op = 'UPDATE' and new.book_id <> old.book_id then
    perform public.refresh_book_stats(old.book_id);
  end if;
  return null;
end;
$$;
create trigger ratings_changed after insert or update or delete on public.ratings
  for each row execute function public.ratings_changed();

create or replace function public.touch_rating() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;
create trigger touch_rating before update on public.ratings
  for each row execute function public.touch_rating();

-- reviews: edits are dated; only moderators can hide or unhide
create or replace function public.protect_review() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_moderator() then
    if new.hidden is distinct from old.hidden then raise exception 'only moderators can hide reviews'; end if;
    if new.user_id <> old.user_id or new.book_id <> old.book_id or new.created_at <> old.created_at then
      raise exception 'that cannot be changed';
    end if;
  end if;
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end;
$$;
create trigger protect_review before update on public.reviews
  for each row execute function public.protect_review();

-- ---------------------------------------------------------------- who may do what (row-level security)

alter table public.profiles       enable row level security;
alter table public.ratings        enable row level security;
alter table public.reviews        enable row level security;
alter table public.review_votes   enable row level security;
alter table public.comments       enable row level security;
alter table public.favourites     enable row level security;
alter table public.reports        enable row level security;
alter table public.moderation_log enable row level security;
alter table public.book_stats     enable row level security;

-- profiles: everyone can read; you can change your own settings
create policy "profiles are public" on public.profiles for select using (true);
create policy "edit own profile" on public.profiles for update
  using (id = auth.uid() or public.is_moderator()) with check (id = auth.uid() or public.is_moderator());

-- ratings: readable unless the rater hid them; your own always; write your own while not banned
create policy "ratings readable" on public.ratings for select using (
  user_id = auth.uid()
  or exists (select 1 from public.profiles p where p.id = user_id and p.ratings_public));
create policy "add own rating" on public.ratings for insert
  with check (user_id = auth.uid() and public.is_active());
create policy "change own rating" on public.ratings for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_active());
create policy "remove own rating" on public.ratings for delete using (user_id = auth.uid());

-- reviews: visible unless hidden; writing needs the review requirements
create policy "reviews readable" on public.reviews for select
  using (not hidden or user_id = auth.uid() or public.is_moderator());
create policy "write review" on public.reviews for insert
  with check (user_id = auth.uid() and public.can_review());
create policy "edit own review" on public.reviews for update
  using (user_id = auth.uid() or public.is_moderator())
  with check ((user_id = auth.uid() and public.is_active()) or public.is_moderator());
create policy "delete review" on public.reviews for delete
  using (user_id = auth.uid() or public.is_moderator());

-- votes: one per reader and review, never on your own
create policy "votes readable" on public.review_votes for select using (true);
create policy "vote" on public.review_votes for insert with check (
  user_id = auth.uid() and public.is_active()
  and not exists (select 1 from public.reviews r where r.id = review_id and r.user_id = auth.uid()));
create policy "change vote" on public.review_votes for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_active());
create policy "remove vote" on public.review_votes for delete using (user_id = auth.uid());

-- comments: visible unless hidden; 20 a day; only moderators edit (to hide)
create policy "comments readable" on public.comments for select
  using (not hidden or user_id = auth.uid() or public.is_moderator());
create policy "write comment" on public.comments for insert
  with check (user_id = auth.uid() and public.can_comment());
create policy "moderate comment" on public.comments for update
  using (public.is_moderator()) with check (public.is_moderator());
create policy "delete comment" on public.comments for delete
  using (user_id = auth.uid() or public.is_moderator());

-- favourites: public; your own 5
create policy "favourites readable" on public.favourites for select using (true);
create policy "own favourites" on public.favourites for all
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.is_active());

-- reports: anyone signed in can file; only moderators read and close them
create policy "file report" on public.reports for insert
  with check (reporter = auth.uid() and status = 'open' and public.can_report());
create policy "moderators read reports" on public.reports for select using (public.is_moderator());
create policy "moderators close reports" on public.reports for update
  using (public.is_moderator()) with check (public.is_moderator());

-- moderation log: moderators only
create policy "moderators read log" on public.moderation_log for select using (public.is_moderator());
create policy "moderators write log" on public.moderation_log for insert
  with check (public.is_moderator() and moderator = auth.uid());

-- book stats: everyone reads; only the database itself writes (no policy for writing)
create policy "stats readable" on public.book_stats for select using (true);

-- ---------------------------------------------------------------- access for the site's keys

grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update, delete on public.ratings, public.reviews, public.review_votes, public.comments,
  public.favourites, public.reports, public.moderation_log to authenticated;
grant update on public.profiles to authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;
revoke execute on function public.refresh_book_stats(integer) from public, anon, authenticated;
revoke execute on function public.refresh_all_book_stats() from public, anon, authenticated;
