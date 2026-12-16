-- =====================================================================
-- 보조 강사
--   · 강의를 만든 강사(주강사)가 보조 강사의 Google 이메일을 적어 둔다(강의마다 5명까지).
--   · 그 이메일로 Google 로그인한 사람은 그 강의에서 주강사와 같은 권한을 갖는다
--     (진행·핑·퐁 관리·투표·발표 화면·등록·설문·추첨·문자·시작/연장/종료).
--   · 강의 삭제와 보조 강사 추가·해제는 주강사만.
--   · 권한 검사는 모두 is_room_host() 를 거치므로, 이 함수가 보조 강사도 강사로 본다.
-- (20261211030000_admin_stats.sql 다음에 실행)
-- =====================================================================

create table if not exists public.room_cohosts (
  room_id    uuid not null references public.rooms(id) on delete cascade,
  email      text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  added_at   timestamptz not null default now(),
  primary key (room_id, email)
);
create index if not exists room_cohosts_email_idx on public.room_cohosts (email);
alter table public.room_cohosts enable row level security;
revoke all on public.room_cohosts from anon;
revoke update on public.room_cohosts from authenticated;

-- ---------------------------------------------------------------------
-- 권한 판단 함수
-- ---------------------------------------------------------------------
-- 지금 로그인한 사람의 Google 이메일(익명·이메일 가입 계정이면 null)
create or replace function public.my_google_email()
returns text language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
   where u.id = (select auth.uid())
     and coalesce(u.is_anonymous, false) = false
     and (u.raw_app_meta_data -> 'providers') ? 'google'
$$;

create or replace function public.is_room_owner(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms r where r.id = p_room and r.host_id = (select auth.uid()))
$$;

create or replace function public.is_room_cohost(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.room_cohosts c
     where c.room_id = p_room and c.email = (select public.my_google_email())
  )
$$;

-- 주강사이거나 보조 강사인가. RLS·서버 함수의 '강사' 검사는 모두 이 함수를 쓴다.
create or replace function public.is_room_host(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_room_owner(p_room) or public.is_room_cohost(p_room)
$$;

-- ---------------------------------------------------------------------
-- 보조 강사 목록: 강사(주·보조)는 보고, 주강사만 추가·해제한다.
-- ---------------------------------------------------------------------
create or replace function public.room_cohosts_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.email := lower(btrim(new.email));
  new.added_at := now();
  -- 동시에 여러 명을 추가해도 5명을 넘지 않게 강의실 단위로 줄 세운다
  perform pg_advisory_xact_lock(hashtextextended('cohost:' || new.room_id::text, 0));
  if (select count(*) from public.room_cohosts where room_id = new.room_id) >= 5 then
    raise exception 'cohost_limit' using errcode = '54000';
  end if;
  if exists (
    select 1 from public.rooms r join auth.users u on u.id = r.host_id
     where r.id = new.room_id and lower(u.email) = new.email
  ) then
    raise exception 'cohost_is_owner' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists room_cohosts_before_insert on public.room_cohosts;
create trigger room_cohosts_before_insert before insert on public.room_cohosts
  for each row execute function public.room_cohosts_before_insert();

drop policy if exists room_cohosts_select on public.room_cohosts;
create policy room_cohosts_select on public.room_cohosts for select to authenticated
  using (public.is_room_host(room_id));
drop policy if exists room_cohosts_insert on public.room_cohosts;
create policy room_cohosts_insert on public.room_cohosts for insert to authenticated
  with check (public.is_room_owner(room_id));
drop policy if exists room_cohosts_delete on public.room_cohosts;
create policy room_cohosts_delete on public.room_cohosts for delete to authenticated
  using (public.is_room_owner(room_id));

-- ---------------------------------------------------------------------
-- rooms: 보조 강사도 읽고 고친다. 삭제는 주강사만(기존 정책 그대로).
-- host_id 는 고칠 수 있는 열이 아니므로 보조 강사가 주강사를 바꿀 수 없다.
-- ---------------------------------------------------------------------
drop policy if exists rooms_select on public.rooms;
create policy rooms_select on public.rooms for select to authenticated
  using (host_id = (select auth.uid()) or public.is_room_member(id) or public.is_room_cohost(id));
drop policy if exists rooms_update on public.rooms;
create policy rooms_update on public.rooms for update to authenticated
  using (public.is_room_host(id)) with check (public.is_room_host(id));

-- ---------------------------------------------------------------------
-- 강의 시작·연장·종료: 주강사만 → 강사(주·보조)
-- ---------------------------------------------------------------------
create or replace function public.start_room(p_room uuid)
returns public.rooms language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
  i int;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or not public.is_room_host(r.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if r.status <> 'draft' then raise exception 'already_started' using errcode = '22023'; end if;

  for i in 1..30 loop
    begin
      update public.rooms
         set status = 'live',
             code = public.generate_room_code(),
             started_at = now(),
             expires_at = now() + interval '24 hours',
             purge_content_at = now() + interval '72 hours',
             purge_pii_at = now() + interval '24 hours' + interval '7 days'
       where id = p_room
       returning * into r;
      exit;
    exception when unique_violation then
      -- 코드가 겹치면 다시 뽑는다
    end;
  end loop;
  if r.status <> 'live' then raise exception 'code_generation_failed'; end if;

  update public.room_surveys set status = 'open', opens_at = now()
   where room_id = p_room and timing = 'pre' and status = 'ready';
  return r;
end $$;

create or replace function public.extend_room(p_room uuid, p_hours int)
returns public.rooms language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
  v_new timestamptz;
  v_delta interval;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or not public.is_room_host(r.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if r.status <> 'live' then raise exception 'not_live' using errcode = '22023'; end if;
  if p_hours < 1 or p_hours > 24 then raise exception 'invalid_hours' using errcode = '22023'; end if;

  v_new := least(greatest(r.expires_at, now()) + make_interval(hours => p_hours), r.started_at + interval '48 hours');
  v_delta := v_new - r.expires_at;
  if v_delta <= interval '0' then raise exception 'extension_limit' using errcode = '22023'; end if;

  update public.rooms
     set expires_at = v_new,
         purge_content_at = purge_content_at + v_delta,
         purge_pii_at = purge_pii_at + v_delta
   where id = p_room
   returning * into r;
  return r;
end $$;

create or replace function public.close_room(p_room uuid)
returns public.rooms language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or not public.is_room_host(r.id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if r.status = 'closed' then return r; end if;
  if r.status = 'draft' then raise exception 'not_live' using errcode = '22023'; end if;

  update public.rooms
     set status = 'closed',
         closed_at = now(),
         expires_at = least(expires_at, now()),
         registration = case when registration = 'open' then 'closed' else registration end,
         purge_pii_at = now() + interval '7 days'
   where id = p_room
   returning * into r;
  update public.room_surveys set status = 'closed', closes_at = now()
   where room_id = p_room and status = 'open' and not coalesce(link_until > now(), false);
  -- 파기 시각이 당겨졌으면 링크 기한도 맞춘다.
  update public.room_surveys set link_until = r.purge_pii_at
   where room_id = p_room and link_until > r.purge_pii_at;
  return r;
end $$;

-- ---------------------------------------------------------------------
-- 핑·퐁 작성: 보조 강사 글도 강사 글로(이름은 '보조 강사')
-- ---------------------------------------------------------------------
create or replace function public.nodes_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_room     public.rooms;
  v_parent   public.nodes;
  v_ping     public.nodes;
  v_is_host  boolean;
  v_is_owner boolean;
  v_nick     text;
  v_opts     int;
begin
  select * into v_room from public.rooms where id = new.room_id;
  if v_room.id is null then raise exception 'room_not_found' using errcode = 'P0002'; end if;
  v_is_owner := v_room.host_id = auth.uid();
  v_is_host := v_is_owner or public.is_room_cohost(new.room_id);
  if auth.uid() is not null then new.author_id := auth.uid(); end if;

  if new.type in ('ping', 'poll') then
    if new.parent_id is not null then raise exception 'ping_has_no_parent' using errcode = '22023'; end if;
    new.ping_id := new.id;
    new.opened_at := null;
    if new.type = 'poll' then
      v_opts := jsonb_array_length(coalesce(new.meta -> 'options', '[]'::jsonb));
      if v_opts < 2 or v_opts > 6 then raise exception 'poll_needs_2_to_6_options' using errcode = '22023'; end if;
      new.meta := jsonb_set(new.meta, '{status}', '"ready"');
    end if;
    if new.sort_order = 0 then
      select coalesce(max(sort_order), 0) + 1 into new.sort_order
      from public.nodes where room_id = new.room_id and type in ('ping', 'poll');
    end if;
  elsif new.type = 'pong' then
    select * into v_parent from public.nodes where id = new.parent_id;
    if v_parent.id is null or v_parent.type <> 'ping' or v_parent.room_id <> new.room_id then
      raise exception 'pong_parent_must_be_ping' using errcode = '22023';
    end if;
    if v_parent.is_closed then raise exception 'ping_closed' using errcode = '22023'; end if;
    if v_parent.opened_at is null and not v_is_host then raise exception 'ping_not_open' using errcode = '22023'; end if;
    new.ping_id := v_parent.id;
  elsif new.type = 'reply' then
    select * into v_parent from public.nodes where id = new.parent_id;
    if v_parent.id is null or v_parent.type <> 'pong' or v_parent.room_id <> new.room_id then
      raise exception 'reply_parent_must_be_pong' using errcode = '22023';
    end if;
    select * into v_ping from public.nodes where id = v_parent.ping_id;
    if v_ping.is_closed then raise exception 'ping_closed' using errcode = '22023'; end if;
    new.ping_id := v_parent.ping_id;
  end if;

  if new.type in ('pong', 'reply') then
    -- 반응 개수 등은 서버만 쓴다
    new.meta := '{}'::jsonb;
    if char_length(new.content) > 1000 then
      raise exception 'content_too_long' using errcode = '22001';
    end if;
  end if;
  if char_length(btrim(new.content)) = 0 and jsonb_array_length(new.attachments) = 0 then
    raise exception 'empty_content' using errcode = '22023';
  end if;
  if not public.validate_attachments(new.attachments) then
    raise exception 'invalid_attachment' using errcode = '22023';
  end if;

  if v_is_host then
    new.is_host := true;
    new.author_nickname := case when v_is_owner then '강사' else '보조 강사' end;
  else
    select nickname into v_nick from public.room_members where room_id = new.room_id and user_id = auth.uid();
    new.is_host := false;
    new.author_nickname := coalesce(v_nick, '');
  end if;

  new.is_hidden := false;
  new.is_closed := false;
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- 입장: 보조 강사가 교육생 화면으로 들어와도 강사로 표시
-- ---------------------------------------------------------------------
create or replace function public.join_room(p_code text, p_nickname text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  r       public.rooms;
  v_uid   uuid := auth.uid();
  v_nick  text := btrim(coalesce(p_nickname, ''));
  v_colors text[] := array['#FF6A3D','#5A68F8','#15B596','#9157FB','#F2A516','#E5484D','#0EA5E9','#D946EF','#22A06B','#F97316','#6366F1','#14B8A6'];
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform public.check_code_attempts();
  select * into r from public.rooms
   where code = public.normalize_room_code(p_code) and status = 'live' and expires_at > now();
  if r.id is null then
    insert into public.code_attempts (user_id) values (v_uid);
    return null;
  end if;

  if exists (select 1 from public.room_members where room_id = r.id and user_id = v_uid) then
    return r.id;
  end if;

  if char_length(v_nick) < 2 or char_length(v_nick) > 12 then
    raise exception 'invalid_nickname' using errcode = '22023';
  end if;
  if v_nick in ('강사', '보조 강사') or exists (
    select 1 from public.room_members where room_id = r.id and lower(nickname) = lower(v_nick)
  ) then
    raise exception 'nickname_taken' using errcode = '23505';
  end if;

  insert into public.room_members (room_id, user_id, nickname, color, is_host)
  values (r.id, v_uid, v_nick, v_colors[1 + floor(random() * array_length(v_colors, 1))::int], public.is_room_host(r.id));
  return r.id;
end $$;

-- ---------------------------------------------------------------------
-- 강사 대시보드 목록: 내가 만든 강의 + 보조 강사로 지정된 강의. role 로 구분한다.
-- ---------------------------------------------------------------------
drop function if exists public.my_rooms();
create function public.my_rooms()
returns table (room jsonb, member_count bigint, ping_count bigint, pong_count bigint, role text)
language sql stable security invoker set search_path = '' as $$
  select to_jsonb(r),
         (select count(*) from public.room_members m where m.room_id = r.id and not m.is_host),
         (select count(*) from public.nodes n where n.room_id = r.id and n.type in ('ping', 'poll')),
         (select count(*) from public.nodes n where n.room_id = r.id and n.type in ('pong', 'reply') and not n.is_hidden),
         case when r.host_id = (select auth.uid()) then 'owner' else 'cohost' end
  from public.rooms r
  where r.host_id = (select auth.uid()) or public.is_room_cohost(r.id)
  order by coalesce(r.started_at, r.created_at) desc
$$;

-- ---------------------------------------------------------------------
-- 실행 권한
-- ---------------------------------------------------------------------
revoke execute on function
  public.my_google_email(), public.is_room_owner(uuid), public.is_room_cohost(uuid),
  public.room_cohosts_before_insert(), public.my_rooms()
  from public, anon;
grant execute on function
  public.my_google_email(), public.is_room_owner(uuid), public.is_room_cohost(uuid), public.my_rooms()
  to authenticated;
grant select, insert, delete on public.room_cohosts to authenticated;
