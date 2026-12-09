-- =====================================================================
-- 경품 추첨 사용 여부: [관리]에서 켜야 [경품 추첨] 탭이 나타난다.
-- (20261209000000_prize_draw.sql 다음에 실행)
-- =====================================================================
alter table public.rooms add column prize_enabled boolean not null default false;
grant update (prize_enabled) on public.rooms to authenticated;

create or replace function public.rooms_prize_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.prize_enabled := false;
  new.prize_entry := 'off';
  new.prize_token := public.new_reg_token();
  return new;
end $$;

create or replace function public.rooms_prize_before_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.prize_entry = 'open' and old.prize_entry is distinct from 'open' then
    if not new.prize_enabled then raise exception 'prize_disabled' using errcode = '22023'; end if;
    if btrim(new.controller_name) = '' then raise exception 'controller_required' using errcode = '22023'; end if;
    if new.status = 'closed' then raise exception 'room_closed' using errcode = '22023'; end if;
    if new.purge_pii_at is null then new.purge_pii_at := now() + interval '30 days'; end if;
  end if;
  -- 강의가 끝나거나 경품 추첨을 끄면 응모도 마감한다.
  if new.prize_entry = 'open' and (new.status = 'closed' or not new.prize_enabled) then
    new.prize_entry := 'closed';
  end if;
  return new;
end $$;
revoke execute on function public.rooms_prize_before_insert(), public.rooms_prize_before_update() from public, anon, authenticated;
