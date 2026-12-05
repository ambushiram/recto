-- 2.0e: let moderators replace an offensive username. Run once in Supabase: SQL Editor > New query > paste > Run.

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
