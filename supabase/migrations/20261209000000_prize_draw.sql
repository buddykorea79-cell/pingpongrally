-- =====================================================================
-- 경품 추첨 코너
--   · 응모 링크(/p/:token)로 기관(선택)·부서·성명·휴대폰(숫자만)·개인정보 동의를 받는다.
--   · 강사는 응모자 명단을 내려받고, 명단으로 추첨한다. 추첨 결과(차수)는 강사만 본다.
--   · 응모 정보는 참석자 등록과 같은 기한(purge_pii_at)에 강의실과 함께 지워진다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. 강의실 설정
-- ---------------------------------------------------------------------
alter table public.rooms
  add column prize_entry       text not null default 'off' check (prize_entry in ('off', 'open', 'closed')),
  add column prize_token       text not null default public.new_reg_token() check (prize_token ~ '^[0-9a-f]{12}$'),
  add column prize_collect_org boolean not null default true;
create unique index rooms_prize_token_uniq on public.rooms (prize_token);

grant update (prize_entry, prize_collect_org) on public.rooms to authenticated;

-- ---------------------------------------------------------------------
-- 2. 테이블
-- ---------------------------------------------------------------------
create table public.prize_entries (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  org         text not null default '' check (char_length(org) <= 60),
  dept        text not null check (char_length(dept) between 1 and 60),
  name        text not null check (char_length(name) between 1 and 40),
  phone       text not null check (phone ~ '^01[016789][0-9]{7,8}$'),
  consent_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  unique (room_id, user_id)
);
-- 한 휴대폰 번호는 한 번만 응모한다.
create unique index prize_entries_phone_uniq on public.prize_entries (room_id, phone);
create index prize_entries_user_idx on public.prize_entries (user_id);

create table public.prize_draws (
  id            uuid primary key default gen_random_uuid(),
  room_id       uuid not null references public.rooms(id) on delete cascade,
  round_no      int not null check (round_no between 1 and 999),
  label         text not null default '' check (char_length(label) <= 30),
  prize         text not null default '' check (char_length(prize) <= 40),
  winner_count  int not null check (winner_count between 1 and 3000),
  method        text not null check (method in ('lotto', 'cards', 'survival')),
  progress      text not null default 'manual' check (progress in ('manual', 'auto')),
  exclude_prev  boolean not null default true,
  pool_size     int not null default 0,
  -- [{ entry_id, order, name_masked, last4, status: won|cancelled, replacement_for }]
  winners       jsonb not null default '[]'::jsonb check (jsonb_typeof(winners) = 'array' and jsonb_array_length(winners) <= 6000),
  drawn_at      timestamptz not null default now()
);
create unique index prize_draws_round_uniq on public.prize_draws (room_id, round_no);

-- ---------------------------------------------------------------------
-- 3. 트리거: 새 강의실은 응모를 받지 않는 상태로, 응모를 열 때 동의 문안·파기 기한 확인
-- ---------------------------------------------------------------------
create or replace function public.rooms_prize_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.prize_entry := 'off';
  new.prize_token := public.new_reg_token();
  return new;
end $$;
create trigger rooms_prize_before_insert before insert on public.rooms
  for each row execute function public.rooms_prize_before_insert();

create or replace function public.rooms_prize_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.prize_entry = 'open' and old.prize_entry is distinct from 'open' then
    if btrim(new.controller_name) = '' then raise exception 'controller_required' using errcode = '22023'; end if;
    if new.status = 'closed' then raise exception 'room_closed' using errcode = '22023'; end if;
    if new.purge_pii_at is null then new.purge_pii_at := now() + interval '30 days'; end if;
  end if;
  -- 강의가 끝나면 응모도 마감한다.
  if new.status = 'closed' and new.prize_entry = 'open' then
    new.prize_entry := 'closed';
  end if;
  return new;
end $$;
create trigger rooms_prize_before_update before update on public.rooms
  for each row execute function public.rooms_prize_before_update();

-- ---------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------
alter table public.prize_entries enable row level security;
alter table public.prize_draws   enable row level security;
revoke all on public.prize_entries, public.prize_draws from anon;

-- 응모자는 자기 것만, 강사는 자기 강의실 것 전부. 쓰기는 enter_prize 함수로만.
create policy prize_entries_select on public.prize_entries for select to authenticated
  using (user_id = (select auth.uid()) or public.is_room_host(room_id));
create policy prize_entries_delete on public.prize_entries for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_room_host(room_id));
revoke insert, update on public.prize_entries from authenticated;

create policy prize_draws_all on public.prize_draws for all to authenticated
  using (public.is_room_host(room_id)) with check (public.is_room_host(room_id));

-- ---------------------------------------------------------------------
-- 5. 함수
-- ---------------------------------------------------------------------
-- 응모 링크(/p/:token)로 공개 정보만 조회
create or replace function public.prize_lookup(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'room_id', r.id,
    'title', r.title,
    'room_status', case when r.status = 'live' and r.expires_at <= now() then 'closed' else r.status end,
    'prize_entry', r.prize_entry,
    'collect_org', r.prize_collect_org,
    'controller_name', r.controller_name,
    'contact', r.contact,
    'purge_pii_at', r.purge_pii_at
  )
  from public.rooms r
  where r.prize_token = lower(btrim(p_token)) and r.prize_entry <> 'off'
$$;

-- 응모. 같은 사람(브라우저)은 고쳐 쓰고, 같은 휴대폰 번호는 한 번만 받는다.
create or replace function public.enter_prize(p_token text, p_entry jsonb)
returns public.prize_entries language plpgsql security definer set search_path = '' as $$
declare
  r       public.rooms;
  v_uid   uuid := auth.uid();
  v_org   text := btrim(coalesce(p_entry ->> 'org', ''));
  v_dept  text := btrim(coalesce(p_entry ->> 'dept', ''));
  v_name  text := btrim(coalesce(p_entry ->> 'name', ''));
  v_phone text := regexp_replace(coalesce(p_entry ->> 'phone', ''), '[^0-9]', '', 'g');
  v_row   public.prize_entries;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into r from public.rooms where prize_token = lower(btrim(p_token)) for share;
  if r.id is null or r.prize_entry = 'off' then raise exception 'prize_not_found' using errcode = 'P0002'; end if;
  if r.prize_entry <> 'open' or r.status = 'closed' or (r.status = 'live' and r.expires_at <= now()) then
    raise exception 'prize_closed' using errcode = '22023';
  end if;
  if not coalesce((p_entry ->> 'consent')::boolean, false) then
    raise exception 'consent_required' using errcode = '22023';
  end if;
  if not r.prize_collect_org then v_org := ''; end if;
  if (r.prize_collect_org and v_org = '') or v_dept = '' or v_name = '' then
    raise exception 'prize_missing_fields' using errcode = '22023';
  end if;
  if v_phone !~ '^01[016789][0-9]{7,8}$' then raise exception 'invalid_phone' using errcode = '22023'; end if;
  if exists (select 1 from public.prize_entries where room_id = r.id and phone = v_phone and user_id <> v_uid) then
    raise exception 'prize_duplicate_phone' using errcode = '23505';
  end if;
  if not exists (select 1 from public.prize_entries where room_id = r.id and user_id = v_uid)
     and (select count(*) from public.prize_entries where room_id = r.id) >= 3000 then
    raise exception 'prize_full' using errcode = '54000';
  end if;

  insert into public.prize_entries as pe (room_id, user_id, org, dept, name, phone, consent_at)
  values (r.id, v_uid, left(v_org, 60), left(v_dept, 60), left(v_name, 40), v_phone, now())
  on conflict (room_id, user_id) do update
     set org = excluded.org, dept = excluded.dept, name = excluded.name, phone = excluded.phone,
         consent_at = excluded.consent_at
  returning * into v_row;
  return v_row;
end $$;

-- [지금 파기]에 응모자·추첨 기록도 포함한다.
create or replace function public.purge_pii_now(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_room_host(p_room) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.survey_responses where room_id = p_room;
  delete from public.participants where room_id = p_room;
  delete from public.rosters where room_id = p_room;
  delete from public.prize_entries where room_id = p_room;
  delete from public.prize_draws where room_id = p_room;
end $$;

-- 응모자가 남아 있는 익명 계정은 지우지 않는다.
create or replace function public.stale_anonymous_users(p_limit int default 200)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u
   where u.is_anonymous
     and u.created_at < now() - interval '10 days'
     and not exists (select 1 from public.room_members m where m.user_id = u.id)
     and not exists (select 1 from public.participants p where p.user_id = u.id)
     and not exists (select 1 from public.prize_entries e where e.user_id = u.id)
   limit p_limit
$$;

revoke execute on function public.rooms_prize_before_insert(), public.rooms_prize_before_update() from public, anon, authenticated;
revoke execute on function public.prize_lookup(text), public.enter_prize(text, jsonb) from public, anon;
grant execute on function public.prize_lookup(text), public.enter_prize(text, jsonb), public.purge_pii_now(uuid) to authenticated;
revoke execute on function public.stale_anonymous_users(int) from public, anon, authenticated;
grant execute on function public.stale_anonymous_users(int) to service_role;
