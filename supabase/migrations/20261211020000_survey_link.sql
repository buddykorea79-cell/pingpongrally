-- =====================================================================
-- 만족도 조사 링크(/s/:token)
--   · 강의가 끝난 뒤에도 문자·단체 대화방으로 보낸 링크로 설문에 답할 수 있게 한다.
--   · 강사가 [링크 열기]를 누르면 link_until 까지 링크로 응답을 받는다(최대 14일, 개인정보 파기 시각 전까지).
--   · 링크 응답자는 강의실에 입장하지 않은 사람도 된다(익명 로그인 + submit_survey_link).
--   · 링크가 열려 있는 설문은 강의를 끝내도 닫지 않는다.
-- (20261209010000_prize_enabled.sql 다음에 실행)
-- =====================================================================

alter table public.room_surveys
  add column link_token text not null default public.new_reg_token() check (link_token ~ '^[0-9a-f]{12}$'),
  add column link_until timestamptz;
create unique index room_surveys_link_token_uniq on public.room_surveys (link_token);

-- 문자 발송 기록(Edge Function send-survey-sms 가 service_role 로 쓴다). 번호는 남기지 않는다.
create table public.sms_sends (
  id             uuid primary key default gen_random_uuid(),
  room_id        uuid not null references public.rooms(id) on delete cascade,
  room_survey_id uuid references public.room_surveys(id) on delete set null,
  host_id        uuid not null,
  requested      int not null default 0,
  accepted       int not null default 0,
  failed         int not null default 0,
  created_at     timestamptz not null default now()
);
create index sms_sends_room_idx on public.sms_sends (room_id);
create index sms_sends_host_idx on public.sms_sends (host_id, created_at);
alter table public.sms_sends enable row level security;
revoke all on public.sms_sends from anon;
revoke insert, update, delete on public.sms_sends from authenticated;
create policy sms_sends_select on public.sms_sends for select to authenticated
  using (public.is_room_host(room_id));

-- ---------------------------------------------------------------------
-- 트리거: 토큰은 서버가 정하고, 링크 기한은 서버가 줄인다.
-- ---------------------------------------------------------------------
create or replace function public.room_surveys_link_before_write()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
begin
  if tg_op = 'INSERT' then
    new.link_token := public.new_reg_token();
    new.link_until := null;
    return new;
  end if;

  new.link_token := old.link_token;
  -- 링크 열기(또는 기한 바꾸기): 미래 시각일 때만. 과거 시각은 '링크 닫기'.
  if new.link_until is distinct from old.link_until and new.link_until is not null and new.link_until > now() then
    select * into r from public.rooms where id = new.room_id;
    if r.status = 'draft' or r.purge_pii_at is null then
      raise exception 'room_not_started' using errcode = '22023';
    end if;
    new.link_until := least(new.link_until, now() + interval '14 days', r.purge_pii_at);
    if new.link_until <= now() then raise exception 'link_expired' using errcode = '22023'; end if;
    if new.status <> 'open' then
      new.status := 'open';
      new.opens_at := now();
      new.closes_at := null;
    end if;
  end if;
  -- 설문을 닫으면 링크도 닫는다.
  if new.status = 'closed' and old.status <> 'closed' and new.link_until > now() then
    new.link_until := now();
  end if;
  return new;
end $$;
create trigger room_surveys_link_before_write before insert or update on public.room_surveys
  for each row execute function public.room_surveys_link_before_write();

-- ---------------------------------------------------------------------
-- 강의 종료·만료: 링크가 열려 있는 설문은 닫지 않는다.
-- ---------------------------------------------------------------------
create or replace function public.close_room(p_room uuid)
returns public.rooms language plpgsql security definer set search_path = '' as $$
declare
  r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if r.id is null or r.host_id <> auth.uid() then raise exception 'not_allowed' using errcode = '42501'; end if;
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

create or replace function public.close_expired_rooms()
returns int language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  update public.room_surveys s set status = 'closed', closes_at = now()
    from public.rooms r
   where s.room_id = r.id and s.status = 'open' and r.status = 'live' and r.expires_at <= now()
     and not coalesce(s.link_until > now(), false);
  update public.rooms
     set status = 'closed',
         closed_at = expires_at,
         registration = case when registration = 'open' then 'closed' else registration end
   where status = 'live' and expires_at <= now();
  get diagnostics n = row_count;
  -- 링크 기한이 지난 설문(강의가 끝난 것)은 닫는다.
  update public.room_surveys s set status = 'closed', closes_at = now()
    from public.rooms r
   where s.room_id = r.id and s.status = 'open' and r.status = 'closed'
     and s.link_until is not null and s.link_until <= now();
  delete from public.room_creations where created_at < now() - interval '2 days';
  delete from public.code_attempts where created_at < now() - interval '1 day';
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 링크로 열기·응답
-- ---------------------------------------------------------------------
-- 링크를 한 번도 연 적이 없으면 null. 열었다가 닫았으면 open=false 로 '마감' 안내.
create or replace function public.survey_link_lookup(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'description', s.description,
    'questions', s.questions,
    'anonymous', s.anonymous,
    'open', s.status = 'open' and s.link_until > now(),
    'link_until', s.link_until,
    'room_title', r.title,
    'controller_name', r.controller_name,
    'contact', r.contact,
    'mine', (
      select jsonb_build_object('answers', sr.answers, 'submitted_at', sr.submitted_at)
      from public.survey_responses sr
      where sr.room_survey_id = s.id and sr.user_id = auth.uid()
    )
  )
  from public.room_surveys s
  join public.rooms r on r.id = s.room_id
  where s.link_token = lower(btrim(p_token)) and s.link_until is not null and auth.uid() is not null
$$;

-- 링크 응답은 누구나 RPC 를 직접 부를 수 있으므로, 문항 정의에 맞는 답인지 서버에서 확인한다.
--   single: 선택지 문자열, 또는 {choice, other}(기타는 allowOther 일 때만)
--   multiple: 선택지 배열(중복 없음, maxSelect 이하, 기타는 '__other__:내용')
--   scale: min~max 정수 / short·long: maxLength 이하 문자열 / 필수 문항은 빈 답 불가
create or replace function public.survey_answers_valid(p_questions jsonb, p_answers jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  q       jsonb;
  a       jsonb;
  v_type  text;
  v_opts  jsonb;
  v_other boolean;
  v_req   boolean;
  v_max   int;
  v_n     numeric;
  v_txt   text;
  v_el    jsonb;
  v_ids   text[] := '{}';
begin
  if jsonb_typeof(p_questions) <> 'array' or jsonb_typeof(p_answers) <> 'object' then return false; end if;
  for q in select * from jsonb_array_elements(p_questions) loop
    v_ids := v_ids || (q ->> 'id');
  end loop;
  -- 없는 문항에 대한 답은 받지 않는다.
  if exists (select 1 from jsonb_object_keys(p_answers) k where not (k = any (v_ids))) then return false; end if;

  for q in select * from jsonb_array_elements(p_questions) loop
    v_type := q ->> 'type';
    v_opts := coalesce(q -> 'options', '[]'::jsonb);
    v_other := coalesce((q ->> 'allowOther')::boolean, false);
    v_req := coalesce((q ->> 'required')::boolean, false);
    a := p_answers -> (q ->> 'id');

    -- 빈 답
    if a is null or jsonb_typeof(a) = 'null'
       or (jsonb_typeof(a) = 'string' and btrim(a #>> '{}') = '')
       or (jsonb_typeof(a) = 'array' and jsonb_array_length(a) = 0) then
      if v_req then return false; end if;
      continue;
    end if;

    if v_type = 'single' then
      if jsonb_typeof(a) = 'string' then
        if not (v_opts ? (a #>> '{}')) then return false; end if;
      elsif jsonb_typeof(a) = 'object' then
        v_txt := a ->> 'choice';
        if v_txt = '__other__' then
          if not v_other or length(coalesce(a ->> 'other', '')) > 100 then return false; end if;
          if v_req and btrim(coalesce(a ->> 'other', '')) = '' then return false; end if;
        elsif v_txt is null or not (v_opts ? v_txt) then
          return false;
        end if;
      else
        return false;
      end if;
    elsif v_type = 'multiple' then
      if jsonb_typeof(a) <> 'array' then return false; end if;
      v_max := nullif(q ->> 'maxSelect', '')::int;
      if v_max is not null and jsonb_array_length(a) > v_max then return false; end if;
      if (select count(distinct e) from jsonb_array_elements(a) e) <> jsonb_array_length(a) then return false; end if;
      for v_el in select * from jsonb_array_elements(a) loop
        if jsonb_typeof(v_el) <> 'string' then return false; end if;
        v_txt := v_el #>> '{}';
        if v_txt like '\_\_other\_\_:%' then
          if not v_other or length(v_txt) > 110 then return false; end if;
        elsif not (v_opts ? v_txt) then
          return false;
        end if;
      end loop;
    elsif v_type = 'scale' then
      if jsonb_typeof(a) <> 'number' then return false; end if;
      v_n := (a #>> '{}')::numeric;
      if v_n <> trunc(v_n)
         or v_n < coalesce((q #>> '{scale,min}')::numeric, 1)
         or v_n > coalesce((q #>> '{scale,max}')::numeric, 5) then
        return false;
      end if;
    elsif v_type in ('short', 'long') then
      if jsonb_typeof(a) <> 'string' then return false; end if;
      v_max := coalesce(nullif(q ->> 'maxLength', '')::int, case when v_type = 'short' then 100 else 1000 end);
      if length(a #>> '{}') > v_max then return false; end if;
    else
      return false;
    end if;
  end loop;
  return true;
end $$;

create or replace function public.submit_survey_link(p_token text, p_answers jsonb)
returns public.survey_responses language plpgsql security definer set search_path = '' as $$
declare
  s     public.room_surveys;
  v_uid uuid := auth.uid();
  v_row public.survey_responses;
begin
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into s from public.room_surveys where link_token = lower(btrim(p_token)) for share;
  if s.id is null or s.link_until is null then raise exception 'survey_not_found' using errcode = 'P0002'; end if;
  if s.status <> 'open' or s.link_until <= now() then raise exception 'survey_closed' using errcode = '22023'; end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or pg_column_size(p_answers) > 32768
     or not public.survey_answers_valid(s.questions, p_answers) then
    raise exception 'invalid_answers' using errcode = '22023';
  end if;
  if not exists (select 1 from public.survey_responses where room_survey_id = s.id and user_id = v_uid)
     and (select count(*) from public.survey_responses where room_survey_id = s.id) >= 3000 then
    raise exception 'survey_full' using errcode = '54000';
  end if;

  insert into public.survey_responses as sr (room_survey_id, user_id, answers)
  values (s.id, v_uid, p_answers)
  on conflict (room_survey_id, user_id) do update set answers = excluded.answers, submitted_at = now()
  returning * into v_row;
  return v_row;
end $$;

-- [지금 파기]: 응답을 지우면서 열려 있는 만족도 링크도 닫는다(파기 뒤 다시 쌓이지 않게).
create or replace function public.purge_pii_now(p_room uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_room_host(p_room) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.room_surveys set link_until = now(), status = 'closed', closes_at = now()
   where room_id = p_room and link_until > now();
  delete from public.survey_responses where room_id = p_room;
  delete from public.participants where room_id = p_room;
  delete from public.rosters where room_id = p_room;
  delete from public.prize_entries where room_id = p_room;
  delete from public.prize_draws where room_id = p_room;
end $$;

revoke execute on function public.room_surveys_link_before_write() from public, anon, authenticated;
revoke execute on function public.survey_answers_valid(jsonb, jsonb) from public, anon;
grant execute on function public.survey_answers_valid(jsonb, jsonb), public.purge_pii_now(uuid) to authenticated;
revoke execute on function public.survey_link_lookup(text), public.submit_survey_link(text, jsonb) from public, anon;
grant execute on function public.survey_link_lookup(text), public.submit_survey_link(text, jsonb), public.close_room(uuid) to authenticated;
revoke execute on function public.close_expired_rooms() from public, anon, authenticated;
grant execute on function public.close_expired_rooms() to service_role;
