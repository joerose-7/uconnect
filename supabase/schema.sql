-- UConnect: complete database setup
--
-- Use this file to rebuild the database from scratch in a NEW, empty Supabase project
-- (see "Rebuild from scratch" in README.md). It creates every table, privacy (RLS) rule
-- and function the site needs. Safe to run more than once.
--
-- Already running UConnect? Don't run this file. Run only the newest file in
-- supabase/migrations/ that you haven't run yet.
--
-- Privacy model: only emails on the members list can read or write anything; each
-- member's contacts, notes and briefs are visible only to them; members opt in to share
-- a contact's name, firm and role; officers see counts, never notes or contact names.

create extension if not exists pgcrypto;

-- ---------- membership (the approved email list) ----------
create table if not exists public.members (
  email      text primary key check (email = lower(email)),
  role       text not null default 'member' check (role in ('member','officer')),
  name       text,
  added_by   text,
  added_at   timestamptz not null default now()
);

create or replace function public.my_email() returns text
language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = public.my_email())
$$;

create or replace function public.is_officer() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = public.my_email() and role = 'officer')
$$;

alter table public.members enable row level security;
drop policy if exists members_read on public.members;
create policy members_read on public.members for select using (public.is_member());
drop policy if exists members_insert on public.members;
create policy members_insert on public.members for insert with check (public.is_officer());
drop policy if exists members_update on public.members;
create policy members_update on public.members for update using (public.is_officer()) with check (public.is_officer());
drop policy if exists members_delete on public.members;
create policy members_delete on public.members for delete using (public.is_officer() and email <> public.my_email());

-- ---------- profiles ----------
create table if not exists public.profiles (
  user_id      uuid primary key default auth.uid() references auth.users on delete cascade,
  email        text,
  display_name text,
  about        text not null default '',
  goals        jsonb not null default '[]'::jsonb,
  updated_at   timestamptz not null default now()
);
alter table public.profiles enable row level security;
drop policy if exists profiles_own on public.profiles;
create policy profiles_own on public.profiles for all
  using (user_id = auth.uid() and public.is_member())
  with check (user_id = auth.uid() and public.is_member());

-- ---------- private contacts ----------
create table if not exists public.contacts (
  id         text primary key,
  owner      uuid not null default auth.uid() references auth.users on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  shared     boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists contacts_owner_idx on public.contacts(owner);
alter table public.contacts enable row level security;
drop policy if exists contacts_own on public.contacts;
create policy contacts_own on public.contacts for all
  using (owner = auth.uid() and public.is_member())
  with check (owner = auth.uid() and public.is_member());

-- ---------- who knows whom (opt-in, name/firm/role only) ----------
create table if not exists public.shared_links (
  contact_id  text primary key references public.contacts(id) on delete cascade,
  owner       uuid not null default auth.uid() references auth.users on delete cascade,
  owner_email text not null default public.my_email(),
  owner_name  text,
  name        text not null,
  company     text,
  role        text,
  type        text,
  updated_at  timestamptz not null default now()
);
alter table public.shared_links enable row level security;
drop policy if exists links_read on public.shared_links;
create policy links_read on public.shared_links for select using (public.is_member());
drop policy if exists links_write on public.shared_links;
create policy links_write on public.shared_links for all
  using (owner = auth.uid() and public.is_member())
  with check (owner = auth.uid() and public.is_member());

-- ---------- club alumni directory ----------
create table if not exists public.alumni (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,
  company        text,
  role           text,
  grad_year      text,
  linkedin       text,
  email          text,
  notes          text,
  added_by       uuid default auth.uid() references auth.users on delete set null,
  added_by_email text default public.my_email(),
  created_at     timestamptz not null default now()
);
alter table public.alumni enable row level security;
drop policy if exists alumni_read on public.alumni;
create policy alumni_read on public.alumni for select using (public.is_member());
drop policy if exists alumni_insert on public.alumni;
create policy alumni_insert on public.alumni for insert with check (public.is_member() and added_by = auth.uid());
drop policy if exists alumni_update on public.alumni;
create policy alumni_update on public.alumni for update
  using (public.is_member() and (added_by = auth.uid() or public.is_officer()))
  with check (public.is_member());
drop policy if exists alumni_delete on public.alumni;
create policy alumni_delete on public.alumni for delete
  using (public.is_member() and (added_by = auth.uid() or public.is_officer()));

-- ---------- AI usage (written only by the server function) ----------
create table if not exists public.usage (
  user_id uuid not null references auth.users on delete cascade,
  month   text not null,
  briefs  int not null default 0,
  emails  int not null default 0,
  primary key (user_id, month)
);
alter table public.usage enable row level security;
drop policy if exists usage_own on public.usage;
create policy usage_own on public.usage for select using (user_id = auth.uid());

-- ---------- intro requests between members ----------

create table if not exists public.intro_requests (
  id              uuid primary key default gen_random_uuid(),
  requester       uuid not null default auth.uid() references auth.users on delete cascade,
  requester_email text not null default public.my_email(),
  requester_name  text,
  owner           uuid not null references auth.users on delete cascade,
  owner_email     text,
  owner_name      text,
  contact_id      text,
  contact_name    text not null,
  company         text,
  message         text,
  status          text not null default 'pending' check (status in ('pending','accepted','declined','done','expired')),
  response        text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
alter table public.intro_requests enable row level security;
drop policy if exists intro_read on public.intro_requests;
create policy intro_read on public.intro_requests for select
  using (public.is_member() and (requester = auth.uid() or owner = auth.uid()));
drop policy if exists intro_insert on public.intro_requests;
create policy intro_insert on public.intro_requests for insert
  with check (public.is_member() and requester = auth.uid() and owner <> auth.uid());
drop policy if exists intro_update on public.intro_requests;
create policy intro_update on public.intro_requests for update
  using (public.is_member() and (owner = auth.uid() or requester = auth.uid()))
  with check (public.is_member() and (owner = auth.uid() or requester = auth.uid()));
drop policy if exists intro_delete on public.intro_requests;
create policy intro_delete on public.intro_requests for delete
  using (public.is_member() and requester = auth.uid());

-- ---------- club-wide settings (AI quality: standard or economy) ----------
create table if not exists public.app_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
drop policy if exists settings_read on public.app_settings;
create policy settings_read on public.app_settings for select using (public.is_member());
drop policy if exists settings_insert on public.app_settings;
create policy settings_insert on public.app_settings for insert with check (public.is_officer());
drop policy if exists settings_update on public.app_settings;
create policy settings_update on public.app_settings for update using (public.is_officer()) with check (public.is_officer());
insert into public.app_settings (key, value) values ('model', 'standard') on conflict (key) do nothing;

-- ---------- months in LA time ----------
create or replace function public.uc_month() returns text
language sql stable as $$ select to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM') $$;

-- ---------- airtight AI spending cap (called only by the AI server function) ----------
-- Adds one to this month's count only if the member is still under the cap, in a single
-- statement, so two clicks at the same moment can't both get through.
create or replace function public.claim_usage(p_user uuid, p_kind text, p_cap int)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_month text := public.uc_month();
  v_briefs int;
  v_emails int;
begin
  if p_kind not in ('brief', 'email') then
    raise exception 'Unknown usage kind: %', p_kind;
  end if;
  insert into usage (user_id, month, briefs, emails) values (p_user, v_month, 0, 0)
  on conflict (user_id, month) do nothing;

  if p_kind = 'brief' then
    update usage set briefs = briefs + 1
     where user_id = p_user and month = v_month and briefs < p_cap
    returning briefs, emails into v_briefs, v_emails;
  else
    update usage set emails = emails + 1
     where user_id = p_user and month = v_month and emails < p_cap
    returning briefs, emails into v_briefs, v_emails;
  end if;

  if not found then
    select briefs, emails into v_briefs, v_emails from usage where user_id = p_user and month = v_month;
    return jsonb_build_object('ok', false, 'month', v_month, 'briefs', v_briefs, 'emails', v_emails);
  end if;
  return jsonb_build_object('ok', true, 'month', v_month, 'briefs', v_briefs, 'emails', v_emails);
end $$;

-- Gives a claimed slot back when the AI call fails.
create or replace function public.refund_usage(p_user uuid, p_kind text, p_month text)
returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_kind = 'brief' then
    update usage set briefs = greatest(briefs - 1, 0) where user_id = p_user and month = p_month;
  elsif p_kind = 'email' then
    update usage set emails = greatest(emails - 1, 0) where user_id = p_user and month = p_month;
  end if;
end $$;

-- Only the server (service role) may claim or refund. Members can't call these.
revoke all on function public.claim_usage(uuid, text, int) from public, anon, authenticated;
revoke all on function public.refund_usage(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_usage(uuid, text, int) to service_role;
grant execute on function public.refund_usage(uuid, text, text) to service_role;

-- ---------- is a given account a current member? ----------
create or replace function public.is_member_uid(p_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.members m join auth.users u on lower(u.email) = m.email
    where u.id = p_uid
  )
$$;

-- Removed members' shared contacts disappear from "who knows whom".
drop policy if exists links_read on public.shared_links;
create policy links_read on public.shared_links for select
  using (public.is_member() and public.is_member_uid(owner));

-- New intro requests can only go to current members.
drop policy if exists intro_insert on public.intro_requests;
create policy intro_insert on public.intro_requests for insert
  with check (public.is_member() and requester = auth.uid() and owner <> auth.uid() and public.is_member_uid(owner));

-- ---------- intro requests can expire ----------
alter table public.intro_requests drop constraint if exists intro_requests_status_check;
alter table public.intro_requests add constraint intro_requests_status_check
  check (status in ('pending', 'accepted', 'declined', 'done', 'expired'));

-- ---------- the club always keeps at least one officer ----------
create or replace function public.guard_last_officer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.role = 'officer' and (tg_op = 'DELETE' or new.role <> 'officer') then
    if not exists (select 1 from public.members where role = 'officer' and email <> old.email) then
      raise exception 'UConnect needs at least one officer. Make someone else an officer first.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists members_keep_an_officer on public.members;
create trigger members_keep_an_officer
  before update or delete on public.members
  for each row execute function public.guard_last_officer();

-- ---------- officers: remove a member cleanly ----------
-- Takes the email off the list, hides their shared contacts, closes intro requests they
-- were part of, and (optionally) deletes their account and everything in it.
create or replace function public.remove_member(p_email text, p_delete_data boolean default false)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_email  text := lower(trim(coalesce(p_email, '')));
  v_uid    uuid;
  v_links  int := 0;
  v_closed int := 0;
  v_cancel int := 0;
begin
  if not public.is_officer() then
    raise exception 'Only officers can remove members.';
  end if;
  if v_email = public.my_email() then
    raise exception 'You can''t remove yourself here. To leave, use Delete my account in About me.';
  end if;
  if not exists (select 1 from public.members where email = v_email) then
    raise exception 'That email isn''t on the member list.';
  end if;

  select id into v_uid from auth.users where lower(email) = v_email limit 1;
  delete from public.members where email = v_email;  -- the last-officer guard runs here

  if v_uid is not null then
    delete from public.shared_links where owner = v_uid;
    get diagnostics v_links = row_count;
    update public.contacts set shared = false where owner = v_uid and shared;
    update public.intro_requests
       set status = 'declined', response = 'This member is no longer in UConsulting.', updated_at = now()
     where owner = v_uid and status in ('pending', 'accepted');
    get diagnostics v_closed = row_count;
    delete from public.intro_requests where requester = v_uid and status in ('pending', 'accepted');
    get diagnostics v_cancel = row_count;
    if p_delete_data then
      delete from auth.users where id = v_uid;  -- removes their contacts, notes, briefs, goals and usage
    end if;
  end if;

  return jsonb_build_object('ok', true, 'email', v_email, 'had_account', v_uid is not null,
    'links_hidden', v_links, 'intros_closed', v_closed + v_cancel, 'data_deleted', p_delete_data and v_uid is not null);
end $$;

-- ---------- members: delete my own account and data ----------
-- Deletes the signed-in member's account and everything in it. Their email stays on the
-- member list, so signing in again later starts a fresh, empty account.
create or replace function public.delete_my_account()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Please sign in again.';
  end if;
  delete from auth.users where id = v_uid;  -- removes contacts, shared contacts, notes, goals, usage and intro requests
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.remove_member(text, boolean) from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.remove_member(text, boolean) to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------- daily keep-alive + housekeeping ----------
-- Called once a day by .github/workflows/keepalive.yml. Keeps the free project from pausing
-- and marks intro requests with no answer after 30 days as expired.
create or replace function public.keepalive()
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_expired int;
begin
  update public.intro_requests set status = 'expired', updated_at = now()
   where status = 'pending' and created_at < now() - interval '30 days';
  get diagnostics v_expired = row_count;
  return jsonb_build_object('ok', true, 'at', now(), 'intros_expired', v_expired);
end $$;

revoke all on function public.keepalive() from public;
grant execute on function public.keepalive() to anon, authenticated;

-- ---------- officer dashboard: count this month's briefs in LA time ----------
create or replace function public.club_stats()
returns table (
  email text, name text, role text, signed_in boolean,
  contacts int, shared int, firms int, chats_done int, chats_upcoming int,
  briefs_this_month int, intros_made int, last_active timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_officer() then
    raise exception 'Officers only';
  end if;
  return query
  select m.email, coalesce(p.display_name, m.name), m.role, (u.id is not null),
    (select count(*)::int from contacts c where c.owner = u.id),
    (select count(*)::int from contacts c where c.owner = u.id and c.shared),
    (select count(distinct nullif(lower(c.data->>'company'), ''))::int from contacts c where c.owner = u.id),
    (select count(*)::int from contacts c
       cross join lateral jsonb_array_elements(coalesce(c.data->'meetings', '[]'::jsonb)) x
       where c.owner = u.id and x->>'status' = 'done'),
    (select count(*)::int from contacts c
       cross join lateral jsonb_array_elements(coalesce(c.data->'meetings', '[]'::jsonb)) x
       where c.owner = u.id and coalesce(x->>'status','') <> 'done' and x->>'date' >= to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM-DD')),
    coalesce((select us.briefs from usage us where us.user_id = u.id and us.month = public.uc_month()), 0),
    (select count(*)::int from intro_requests ir where ir.owner = u.id and ir.status = 'done'),
    (select max(c.updated_at) from contacts c where c.owner = u.id)
  from members m
  left join auth.users u on lower(u.email) = m.email
  left join profiles p on p.user_id = u.id
  order by m.role desc, m.email;
end $$;

revoke all on function public.club_stats() from public, anon;
grant execute on function public.club_stats() to authenticated;

-- ---------- first officer ----------
-- Change this to the Google email of the person setting up UConnect, then run the file.
-- That person can add everyone else from the Officers page.
insert into public.members (email, role, name)
values (lower('CHANGE-ME@gmail.com'), 'officer', 'First officer')
on conflict (email) do nothing;
