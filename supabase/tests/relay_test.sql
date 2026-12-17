-- Behavioural checks for the relay migration. Any failure raises.
\set ON_ERROR_STOP on
insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a'), -- desktop core
  ('00000000-0000-0000-0000-00000000000b'), -- paired phone
  ('00000000-0000-0000-0000-00000000000c'); -- stranger

create function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u, ''), false);
end $$;

create function pg_temp.expect_error(sql text, label text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'expected failure: %', label;
exception when others then
  if sqlerrm like 'expected failure:%' then raise; end if;
end $$;

-- Can the current user send on, and receive from, a topic? (Both must agree.)
create function pg_temp.can(t text) returns boolean language plpgsql as $$
declare sent boolean := true; seen int;
begin
  perform set_config('realtime.topic', t, false);
  begin
    insert into realtime.messages (topic, extension, payload) values (t, 'broadcast', '{}');
  exception when insufficient_privilege then
    sent := false;
  end;
  select count(*) into seen from realtime.messages m where m.topic = t;
  if sent and seen = 0 then raise exception 'sent on % but cannot read it', t; end if;
  if not sent and seen > 0 then raise exception 'reads % without send rights', t; end if;
  return sent;
end $$;
grant execute on function pg_temp.as_user(text), pg_temp.expect_error(text, text), pg_temp.can(text) to authenticated;

set role authenticated;

-- Not signed in: nothing works.
select pg_temp.as_user(null);
select pg_temp.expect_error($$ select public.null_claim_vault('AAAAAAAAAAAAAAAAAAAAAA') $$, 'anon claim');

-- Core claims its room; a second claim by the same install is idempotent.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.null_claim_vault('AAAAAAAAAAAAAAAAAAAAAA');
select public.null_claim_vault('AAAAAAAAAAAAAAAAAAAAAA');
select pg_temp.expect_error($$ select public.null_claim_vault('bad room!') $$, 'room format');

-- A stranger cannot take it over or add themselves.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$ select public.null_claim_vault('AAAAAAAAAAAAAAAAAAAAAA') $$, 'steal room');
select pg_temp.expect_error($$ select public.null_add_member('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-00000000000c') $$, 'self add');
select pg_temp.expect_error($$ insert into public.null_vault_members (room, member) values ('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-00000000000c') $$, 'direct insert');
do $$ begin
  if (select count(*) from public.null_vaults) <> 0 then raise exception 'stranger sees vault rows'; end if;
end $$;

-- Realtime: before pairing the phone can use only the pairing channel.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  if not pg_temp.can('null:pair-AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'phone blocked from pair channel'; end if;
  if pg_temp.can('null:AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'unpaired phone reached vault channel'; end if;
  if pg_temp.can('null:pair-ZZZZZZZZZZZZZZZZZZZZZZ') then raise exception 'pair channel of unknown room'; end if;
  if pg_temp.can('other:topic') then raise exception 'foreign topic allowed'; end if;
end $$;

-- Core approves the phone (after the SAS check on the desktop).
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.null_add_member('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$ select public.null_add_member('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-0000000000ff') $$, 'unknown uid');
do $$ begin
  if not pg_temp.can('null:AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'owner blocked'; end if;
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  if not pg_temp.can('null:AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'member blocked'; end if;
end $$;
select pg_temp.expect_error($$ select public.null_remove_member('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-00000000000a') $$, 'member removes');

select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin
  if pg_temp.can('null:AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'stranger reached vault channel'; end if;
end $$;

-- Revoke on the desktop removes channel access.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.null_remove_member('AAAAAAAAAAAAAAAAAAAAAA', '00000000-0000-0000-0000-00000000000b');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  if pg_temp.can('null:AAAAAAAAAAAAAAAAAAAAAA') then raise exception 'revoked phone still has access'; end if;
end $$;

reset role;
\echo ALL RELAY SQL CHECKS PASSED
