-- Null relay on Supabase Realtime (master prompt §15–17).
--
-- Supabase is only a transport. Every frame is end-to-end encrypted between
-- the desktop core and each paired device, so this schema never holds
-- prompts, code or state: just who may join which broadcast channel.
--
-- Model
--   * Every install (desktop core, phone) signs in anonymously.
--   * The desktop claims a vault: a 128-bit random room id from the pairing QR.
--   * After the user approves a phone on the desktop (SAS compared), the core
--     adds the phone's auth uid as a member.
--   * Private channel `null:<room>`: owner and members only.
--   * Private channel `null:pair-<room>`: any signed-in user who knows the room.
--     Pairing frames are sealed with the single-use QR secret, so knowing the
--     room alone lets a stranger send noise, nothing more.
--
-- Apps only ever use the anon/publishable key. Tables have RLS on and no
-- write policies: all writes go through the SECURITY DEFINER functions below,
-- which check auth.uid() themselves.

create table if not exists public.null_vaults (
  room text primary key check (room ~ '^[A-Za-z0-9_-]{16,64}$'),
  owner uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.null_vault_members (
  room text not null references public.null_vaults (room) on delete cascade,
  member uuid not null references auth.users (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (room, member)
);

create index if not exists null_vault_members_member_idx on public.null_vault_members (member);
create index if not exists null_vaults_owner_idx on public.null_vaults (owner);

alter table public.null_vaults enable row level security;
alter table public.null_vault_members enable row level security;

-- Read-only visibility of your own rows. No insert/update/delete policies.
drop policy if exists null_vaults_read on public.null_vaults;
create policy null_vaults_read on public.null_vaults
  for select to authenticated
  using (owner = (select auth.uid()));

drop policy if exists null_members_read on public.null_vault_members;
create policy null_members_read on public.null_vault_members
  for select to authenticated
  using (
    member = (select auth.uid())
    or exists (select 1 from public.null_vaults v where v.room = null_vault_members.room and v.owner = (select auth.uid()))
  );

revoke all on public.null_vaults, public.null_vault_members from anon;
grant select on public.null_vaults, public.null_vault_members to authenticated;

-- ───────────── RPCs (called by the desktop core) ─────────────

create or replace function public.null_claim_vault(p_room text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_owner uuid;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '28000';
  end if;
  if p_room is null or p_room !~ '^[A-Za-z0-9_-]{16,64}$' then
    raise exception 'invalid room' using errcode = '22023';
  end if;
  -- Cheap brake on abuse with the public anon key.
  if (select count(*) from public.null_vaults where owner = v_uid) >= 8 then
    raise exception 'too many vaults for this install' using errcode = '54000';
  end if;
  insert into public.null_vaults (room, owner) values (p_room, v_uid)
  on conflict (room) do nothing;
  select owner into v_owner from public.null_vaults where room = p_room;
  if v_owner <> v_uid then
    raise exception 'room belongs to another install' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.null_add_member(p_room text, p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.null_vaults where room = p_room and owner = auth.uid()) then
    raise exception 'not the vault owner' using errcode = '42501';
  end if;
  if p_member is null or not exists (select 1 from auth.users where id = p_member) then
    raise exception 'unknown member' using errcode = '22023';
  end if;
  if (select count(*) from public.null_vault_members where room = p_room) >= 16 then
    raise exception 'vault is full' using errcode = '54000';
  end if;
  insert into public.null_vault_members (room, member) values (p_room, p_member)
  on conflict do nothing;
end;
$$;

create or replace function public.null_remove_member(p_room text, p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.null_vaults where room = p_room and owner = auth.uid()) then
    raise exception 'not the vault owner' using errcode = '42501';
  end if;
  delete from public.null_vault_members where room = p_room and member = p_member;
end;
$$;

revoke all on function public.null_claim_vault(text) from public, anon;
revoke all on function public.null_add_member(text, uuid) from public, anon;
revoke all on function public.null_remove_member(text, uuid) from public, anon;
grant execute on function public.null_claim_vault(text) to authenticated;
grant execute on function public.null_add_member(text, uuid) to authenticated;
grant execute on function public.null_remove_member(text, uuid) to authenticated;

-- ───────────── Realtime authorization ─────────────

-- May the current user use this Realtime topic?
create or replace function public.null_can_use_topic(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_room text;
begin
  if v_uid is null or p_topic is null or p_topic not like 'null:%' then
    return false;
  end if;
  if p_topic like 'null:pair-%' then
    v_room := substr(p_topic, length('null:pair-') + 1);
    return exists (select 1 from public.null_vaults where room = v_room);
  end if;
  v_room := substr(p_topic, length('null:') + 1);
  return exists (select 1 from public.null_vaults where room = v_room and owner = v_uid)
      or exists (select 1 from public.null_vault_members where room = v_room and member = v_uid);
end;
$$;

revoke all on function public.null_can_use_topic(text) from public, anon;
grant execute on function public.null_can_use_topic(text) to authenticated;

drop policy if exists null_broadcast_receive on realtime.messages;
create policy null_broadcast_receive on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and public.null_can_use_topic((select realtime.topic())));

drop policy if exists null_broadcast_send on realtime.messages;
create policy null_broadcast_send on realtime.messages
  for insert to authenticated
  with check (realtime.messages.extension = 'broadcast' and public.null_can_use_topic((select realtime.topic())));
