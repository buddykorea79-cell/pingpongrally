// =====================================================================
// 만족도 조사 링크 문자 발송 Edge Function
//   강사가 [관리] → [만족도 조사] → [문자 보내기]를 누르면 부른다.
//   SOLAPI(https://solapi.com) 로 보낸다. 키가 없으면 configured:false 를 돌려주고,
//   화면은 '휴대폰 문자 앱으로 보내기·복사' 방식으로 바뀐다.
//
//   배포:   supabase functions deploy send-survey-sms
//   비밀값: supabase secrets set SOLAPI_API_KEY=... SOLAPI_API_SECRET=... SOLAPI_SENDER=0212345678
//           (SOLAPI_SENDER 는 SOLAPI 콘솔에 등록한 발신번호, 숫자만)
//
//   지키는 것
//   · 로그인한 강사(익명 아님)가 자기 강의실의, 링크가 열린 설문에 대해서만 보낼 수 있다.
//   · 문자 내용에 그 설문의 링크가 들어 있어야 한다(아무 문자나 보내는 통로가 되지 않게).
//   · 한 번에 500명, 강사 1명이 24시간에 1,000건, 설문 하나에 하루 10번까지.
//   · 번호는 기록하지 않는다. 몇 건을 보냈는지만 sms_sends 에 남긴다.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2'

const SOLAPI_URL = 'https://api.solapi.com/messages/v4/send-many/detail'
const PHONE_RE = /^01[016789][0-9]{7,8}$/
const MAX_PER_SEND = 500
const MAX_PER_DAY = 1000
const MAX_SENDS_PER_SURVEY = 10

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

/** EUC-KR 기준 바이트 수(한글 2바이트). 90바이트를 넘으면 장문(LMS) */
const smsBytes = (s: string) => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0)
const digits = (s: string) => s.replace(/[^0-9]/g, '')
const mask = (p: string) => `${p.slice(0, 3)}-****-${p.slice(-4)}`

async function solapiAuth(key: string, secret: string) {
  const date = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(date + salt)))
  const signature = [...sig].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `HMAC-SHA256 apiKey=${key}, date=${date}, salt=${salt}, signature=${signature}`
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: who } = await user.auth.getUser()
  if (!who.user || who.user.is_anonymous) return json({ error: 'not_allowed' }, 401)

  const key = Deno.env.get('SOLAPI_API_KEY')
  const secret = Deno.env.get('SOLAPI_API_SECRET')
  const sender = digits(Deno.env.get('SOLAPI_SENDER') ?? '')
  const configured = Boolean(key && secret && sender)

  let body: { mode?: string; roomSurveyId?: string; message?: string; phones?: string[]; includeParticipants?: boolean }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid_request' }, 400)
  }
  if (body.mode === 'status') return json({ configured, sender: configured ? `${sender.slice(0, 3)}****${sender.slice(-2)}` : null })
  if (!configured) return json({ error: 'sms_not_configured' }, 501)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: s } = await admin
    .from('room_surveys')
    .select('id, room_id, title, status, link_token, link_until')
    .eq('id', body.roomSurveyId ?? '')
    .maybeSingle()
  if (!s) return json({ error: 'survey_not_found' }, 404)
  const { data: room } = await admin.from('rooms').select('id, host_id, title').eq('id', s.room_id).maybeSingle()
  if (!room) return json({ error: 'not_allowed' }, 403)
  // 주강사·보조 강사 모두 보낼 수 있다(판단은 DB 의 is_room_host 가 한다).
  if (room.host_id !== who.user.id) {
    const { data: isHost } = await user.rpc('is_room_host', { p_room: room.id })
    if (isHost !== true) return json({ error: 'not_allowed' }, 403)
  }
  if (s.status !== 'open' || !s.link_until || new Date(s.link_until).getTime() <= Date.now()) return json({ error: 'survey_link_closed' }, 409)

  const message = (body.message ?? '').trim()
  if (!message.includes(s.link_token)) return json({ error: 'sms_link_missing' }, 400)
  if (smsBytes(message) > 2000) return json({ error: 'sms_too_long' }, 400)

  // 받는 사람: 등록할 때 휴대폰 번호(선택 동의)를 남긴 참석자 + 강사가 직접 넣은 번호
  const set = new Set<string>()
  if (body.includeParticipants !== false) {
    const { data: parts } = await admin.from('participants').select('phone').eq('room_id', room.id).not('phone', 'is', null)
    for (const p of parts ?? []) if (p.phone) set.add(digits(p.phone))
  }
  for (const p of (body.phones ?? []).slice(0, MAX_PER_SEND * 2)) set.add(digits(String(p)))
  const to = [...set].filter((p) => PHONE_RE.test(p))
  if (!to.length) return json({ error: 'sms_no_recipients' }, 400)
  if (to.length > MAX_PER_SEND) return json({ error: 'sms_too_many' }, 400)

  const since = new Date(Date.now() - 24 * 3600_000).toISOString()
  const { data: recent } = await admin.from('sms_sends').select('accepted, room_survey_id').eq('host_id', who.user.id).gte('created_at', since)
  const usedToday = (recent ?? []).reduce((n, r) => n + (r.accepted ?? 0), 0)
  if (usedToday + to.length > MAX_PER_DAY) return json({ error: 'sms_daily_limit', remaining: Math.max(0, MAX_PER_DAY - usedToday) }, 429)
  if ((recent ?? []).filter((r) => r.room_survey_id === s.id).length >= MAX_SENDS_PER_SURVEY) return json({ error: 'sms_send_limit' }, 429)

  const type = smsBytes(message) > 90 ? 'LMS' : 'SMS'
  const messages = to.map((p) => ({ to: p, from: sender, text: message, type, ...(type === 'LMS' ? { subject: '만족도 조사 안내' } : {}) }))
  let res: Response
  try {
    res = await fetch(SOLAPI_URL, {
      method: 'POST',
      headers: { Authorization: await solapiAuth(key!, secret!), 'content-type': 'application/json' },
      body: JSON.stringify({ messages }),
    })
  } catch (e) {
    console.error('solapi fetch', (e as Error).message)
    return json({ error: 'sms_provider_error' }, 502)
  }
  const out = await res.json().catch(() => ({}))
  if (!res.ok) {
    console.error('solapi', res.status, JSON.stringify(out))
    return json({ error: 'sms_provider_error', detail: out?.errorMessage ?? out?.errorCode ?? res.status }, 502)
  }
  const failedList: { to?: string; statusMessage?: string }[] = out?.failedMessageList ?? []
  const failed = failedList.length
  const accepted = to.length - failed

  await admin.from('sms_sends').insert({ room_id: room.id, room_survey_id: s.id, host_id: who.user.id, requested: to.length, accepted, failed })
  return json({
    requested: to.length,
    accepted,
    failed,
    type,
    failures: failedList.slice(0, 50).map((f) => ({ to: f.to ? mask(digits(f.to)) : '', reason: f.statusMessage ?? '' })),
  })
})
