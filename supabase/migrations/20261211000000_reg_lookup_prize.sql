-- 참석자 등록 동의 문안에 경품 추첨 목적을 적을 수 있도록 registration_lookup 에 prize_enabled 를 더한다.
-- (경품 추첨 대상 = 참석자 등록한 사람으로 바뀌면서 필요해짐)
create or replace function public.registration_lookup(p_token text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'room_id', r.id,
    'title', r.title,
    'room_status', case when r.status = 'live' and r.expires_at <= now() then 'closed' else r.status end,
    'registration', r.registration,
    'code', case when r.status = 'live' and r.expires_at > now() then r.code end,
    'collect_phone', r.collect_phone,
    'consent_version', r.consent_version,
    'controller_name', r.controller_name,
    'contact', r.contact,
    'phone_purpose', r.phone_purpose,
    'purge_pii_at', r.purge_pii_at,
    'roster_orgs', coalesce((
      select jsonb_agg(distinct ro.org) from public.rosters ro where ro.room_id = r.id and ro.org <> ''
    ), '[]'::jsonb),
    'prize_enabled', r.prize_enabled
  )
  from public.rooms r
  where r.reg_token = lower(btrim(p_token)) and r.registration <> 'off'
$$;
