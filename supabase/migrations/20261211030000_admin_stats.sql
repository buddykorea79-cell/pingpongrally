-- =====================================================================
-- 관리자 통계(누가 강의를 열었고 얼마나 참여했는지)
--   · room_stats 는 강의실과 연결(외래 키)이 없어서, 7일 뒤 개인정보 파기나 강사의 삭제로
--     강의실이 지워져도 통계 행은 남는다. 참석자 이름·번호 같은 개인정보는 담지 않고 숫자만 센다.
--   · 숫자는 생길 때마다 늘리기만 한다(72시간 뒤 글 파기, 7일 뒤 파기로 줄지 않는다).
--   · 읽기는 관리자 Google 계정(buddykorea79@gmail.com)만. 쓰기는 트리거만 한다.
-- (20261211020000_survey_link.sql 다음에 실행)
-- =====================================================================

create table if not exists public.room_stats (
  room_id          uuid primary key,              -- 지워진 강의실의 id 도 그대로 남긴다(외래 키 없음)
  host_id          uuid,
  host_email       text,
  host_name        text,
  title            text not null default '',
  status           text not null default 'draft',
  created_at       timestamptz not null default now(),
  started_at       timestamptz,
  closed_at        timestamptz,
  removed_at       timestamptz,                    -- 강의실 행이 지워진 시각
  removed_reason   text,                           -- 'purged'(자동 파기) | 'deleted'(강사가 삭제)
  members          int not null default 0,         -- 입장한 교육생(강사 제외)
  registrations    int not null default 0,         -- 참석자 등록
  pings            int not null default 0,         -- 핑·퀵폴
  pongs            int not null default 0,         -- 퐁·리플(교육생이 남긴 글)
  poll_votes       int not null default 0,
  survey_responses int not null default 0,
  prize_entries    int not null default 0,
  updated_at       timestamptz not null default now()
);
create index if not exists room_stats_host_idx on public.room_stats (host_id);
create index if not exists room_stats_created_idx on public.room_stats (created_at desc);

alter table public.room_stats enable row level security;
revoke all on public.room_stats from anon;
revoke insert, update, delete on public.room_stats from authenticated;

-- 관리자: Google 로 로그인한 buddykorea79@gmail.com 계정만
create or replace function public.is_stats_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = (select auth.uid())
       and lower(u.email) = 'buddykorea79@gmail.com'
       and coalesce(u.is_anonymous, false) = false
       and (u.raw_app_meta_data -> 'providers') ? 'google'
  )
$$;
revoke all on function public.is_stats_admin() from public, anon;
grant execute on function public.is_stats_admin() to authenticated;

drop policy if exists room_stats_admin_select on public.room_stats;
create policy room_stats_admin_select on public.room_stats for select to authenticated
  using ((select public.is_stats_admin()));

-- ---------------------------------------------------------------------
-- 트리거
-- ---------------------------------------------------------------------
create or replace function public.room_stats_on_room()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
  v_name  text;
begin
  if tg_op = 'INSERT' then
    select u.email, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name')
      into v_email, v_name
      from auth.users u where u.id = new.host_id;
    insert into public.room_stats (room_id, host_id, host_email, host_name, title, status, created_at, started_at, closed_at)
    values (new.id, new.host_id, v_email, v_name, new.title, new.status, new.created_at, new.started_at, new.closed_at)
    on conflict (room_id) do nothing;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.title is distinct from old.title or new.status is distinct from old.status
       or new.started_at is distinct from old.started_at or new.closed_at is distinct from old.closed_at then
      update public.room_stats
         set title = new.title, status = new.status, started_at = new.started_at,
             closed_at = new.closed_at, updated_at = now()
       where room_id = new.id;
    end if;
    return new;
  else
    update public.room_stats
       set removed_at = now(),
           removed_reason = case when old.purge_pii_at is not null and old.purge_pii_at <= now() then 'purged' else 'deleted' end,
           updated_at = now()
     where room_id = old.id;
    return old;
  end if;
end $$;

drop trigger if exists room_stats_on_room on public.rooms;
create trigger room_stats_on_room after insert or update or delete on public.rooms
  for each row execute function public.room_stats_on_room();

-- 하위 테이블: 행이 생길 때 해당 숫자를 1 늘린다.
create or replace function public.room_stats_bump()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_room uuid;
begin
  if tg_table_name = 'room_members' then
    if new.is_host then return null; end if;
    update public.room_stats set members = members + 1, updated_at = now() where room_id = new.room_id;
  elsif tg_table_name = 'participants' then
    update public.room_stats set registrations = registrations + 1, updated_at = now() where room_id = new.room_id;
  elsif tg_table_name = 'nodes' then
    if new.type in ('ping', 'poll') then
      update public.room_stats set pings = pings + 1, updated_at = now() where room_id = new.room_id;
    else
      update public.room_stats set pongs = pongs + 1, updated_at = now() where room_id = new.room_id;
    end if;
  elsif tg_table_name = 'poll_votes' then
    select n.room_id into v_room from public.nodes n where n.id = new.node_id;
    update public.room_stats set poll_votes = poll_votes + 1, updated_at = now() where room_id = v_room;
  elsif tg_table_name = 'survey_responses' then
    update public.room_stats set survey_responses = survey_responses + 1, updated_at = now() where room_id = new.room_id;
  elsif tg_table_name = 'prize_entries' then
    update public.room_stats set prize_entries = prize_entries + 1, updated_at = now() where room_id = new.room_id;
  end if;
  return null;
end $$;

drop trigger if exists room_stats_bump on public.room_members;
create trigger room_stats_bump after insert on public.room_members for each row execute function public.room_stats_bump();
drop trigger if exists room_stats_bump on public.participants;
create trigger room_stats_bump after insert on public.participants for each row execute function public.room_stats_bump();
drop trigger if exists room_stats_bump on public.nodes;
create trigger room_stats_bump after insert on public.nodes for each row execute function public.room_stats_bump();
drop trigger if exists room_stats_bump on public.poll_votes;
create trigger room_stats_bump after insert on public.poll_votes for each row execute function public.room_stats_bump();
drop trigger if exists room_stats_bump on public.survey_responses;
create trigger room_stats_bump after insert on public.survey_responses for each row execute function public.room_stats_bump();
drop trigger if exists room_stats_bump on public.prize_entries;
create trigger room_stats_bump after insert on public.prize_entries for each row execute function public.room_stats_bump();

revoke all on function public.room_stats_on_room(), public.room_stats_bump() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 지금 남아 있는 강의실로 처음 채우기(이미 지워진 강의실은 되살릴 수 없다)
-- ---------------------------------------------------------------------
insert into public.room_stats (room_id, host_id, host_email, host_name, title, status, created_at, started_at, closed_at,
                               members, registrations, pings, pongs, poll_votes, survey_responses, prize_entries)
select r.id, r.host_id, u.email, coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name'),
       r.title, r.status, r.created_at, r.started_at, r.closed_at,
       (select count(*) from public.room_members m where m.room_id = r.id and not m.is_host),
       (select count(*) from public.participants p where p.room_id = r.id),
       (select count(*) from public.nodes n where n.room_id = r.id and n.type in ('ping', 'poll')),
       (select count(*) from public.nodes n where n.room_id = r.id and n.type in ('pong', 'reply')),
       (select count(*) from public.poll_votes v join public.nodes n on n.id = v.node_id where n.room_id = r.id),
       (select count(*) from public.survey_responses s where s.room_id = r.id),
       (select count(*) from public.prize_entries e where e.room_id = r.id)
  from public.rooms r
  left join auth.users u on u.id = r.host_id
on conflict (room_id) do nothing;
