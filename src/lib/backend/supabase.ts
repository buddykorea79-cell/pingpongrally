import { createClient, type RealtimePostgresChangesPayload, type SupabaseClient } from '@supabase/supabase-js'
import type { Backend, NewNodeInput, NodePatch, RoomPatch, Session, SubscribeOptions } from './types'
import type {
  CreateRoomInput,
  Participant,
  PingSet,
  PingSetItem,
  PollResults,
  PollVote,
  PrizeDraw,
  PrizeEntry,
  PrizeLookup,
  RallyNode,
  RegistrationInput,
  RegistrationLookup,
  Room,
  RoomEvent,
  RoomLookup,
  RoomMember,
  RoomSummary,
  RoomStat,
  RoomCohost,
  RoomSurvey,
  RosterEntry,
  SurveyAnswer,
  SurveyResponse,
  SurveyResultRow,
  SurveyTemplate,
  SurveyTiming,
  ReactionCounts,
  ReactionKind,
  SurveyLinkLookup,
  SmsStatus,
  SmsSendResult,
} from '../types'
import { AppError } from '../errors'
import { uuid } from '../utils'
import { contentTypeFor, extensionOf } from '../files'

const BUCKET = 'rooms'

function fail(error: { message: string; code?: string } | null): never {
  const msg = error?.message ?? 'unknown_error'
  throw new AppError(msg.split(':')[0].trim(), undefined)
}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) fail(res.error)
  return res.data
}

function toSession(s: { user: { id: string; email?: string | null; is_anonymous?: boolean } } | null): Session | null {
  if (!s) return null
  return { userId: s.user.id, email: s.user.email ?? null, isAnonymous: Boolean(s.user.is_anonymous) }
}

function regPayload(input: RegistrationInput) {
  return {
    org: input.org.trim(),
    dept: input.dept.trim(),
    name: input.name.trim(),
    phone: input.phone?.trim() || null,
    consent_required: input.consent_required,
    consent_optional: input.consent_optional,
  }
}

export function createSupabaseBackend(url: string, anonKey: string): Backend {
  const sb: SupabaseClient = createClient(url, anonKey, {
    // 소셜 로그인에서 돌아올 때 주소의 ?code= 를 세션으로 바꾼다(PKCE).
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storageKey: 'ppr-auth' },
    realtime: { params: { eventsPerSecond: 20 } },
  })

  async function uid(): Promise<string> {
    const { data } = await sb.auth.getSession()
    const id = data.session?.user.id
    if (!id) throw new AppError('not_authenticated')
    return id
  }

  const backend: Backend = {
    mode: 'supabase',

    // ---------- 인증 ----------
    async getSession() {
      const { data } = await sb.auth.getSession()
      return toSession(data.session)
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, session) => cb(toSession(session)))
      return () => data.subscription.unsubscribe()
    },
    async signInWithGoogle(redirectPath) {
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${location.origin}${redirectPath}`, queryParams: { prompt: 'select_account' } },
      })
      if (error) fail(error)
    },
    async signInAnonymously(captchaToken) {
      const { data, error } = await sb.auth.signInAnonymously(captchaToken ? { options: { captchaToken } } : undefined)
      if (error) fail(error)
      return toSession(data.session)!
    },
    async signOut() {
      await sb.auth.signOut()
    },

    // ---------- 강의실 ----------
    async listMyRooms() {
      const rows = check(await sb.rpc('my_rooms')) as { room: Room; member_count: number; ping_count: number; pong_count: number; role?: string }[]
      return rows.map<RoomSummary>((r) => ({
        ...r.room,
        member_count: Number(r.member_count),
        ping_count: Number(r.ping_count),
        pong_count: Number(r.pong_count),
        // 보조 강사 SQL 을 실행하기 전 DB 에는 role 이 없다(모두 내 강의)
        my_role: r.role === 'cohost' ? 'cohost' : 'owner',
      }))
    },
    async createRoom(input: CreateRoomInput) {
      const room = check(
        await sb
          .from('rooms')
          .insert({ title: input.title.trim() })
          .select()
          .single(),
      ) as Room
      if (input.ping_set_id) {
        const set = await backend.getPingSet(input.ping_set_id)
        if (set) await backend.applyPingSet(room.id, set.pings)
      }
      for (const s of input.survey_template_ids ?? []) {
        await backend.attachSurvey(room.id, s.templateId, s.timing, s.anonymous)
      }
      return room
    },
    async getRoom(roomId) {
      return check(await sb.from('rooms').select('*').eq('id', roomId).maybeSingle()) as Room | null
    },
    async updateRoom(roomId, patch: RoomPatch) {
      return check(await sb.from('rooms').update(patch).eq('id', roomId).select().single()) as Room
    },
    async deleteRoom(roomId) {
      check(await sb.from('rooms').delete().eq('id', roomId))
    },
    async startRoom(roomId) {
      return check(await sb.rpc('start_room', { p_room: roomId })) as Room
    },
    async extendRoom(roomId, hours) {
      return check(await sb.rpc('extend_room', { p_room: roomId, p_hours: hours })) as Room
    },
    async closeRoom(roomId) {
      return check(await sb.rpc('close_room', { p_room: roomId })) as Room
    },
    async lookupRoom(code) {
      return (check(await sb.rpc('room_lookup', { p_code: code })) as RoomLookup | null) ?? null
    },

    // ---------- 보조 강사 ----------
    async isRoomHost(roomId) {
      const { data, error } = await sb.rpc('is_room_host', { p_room: roomId })
      return !error && data === true
    },
    async listCohosts(roomId) {
      return check(await sb.from('room_cohosts').select('*').eq('room_id', roomId).order('added_at')) as RoomCohost[]
    },
    async addCohost(roomId, email) {
      const e = email.trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new AppError('invalid_email')
      const res = await sb.from('room_cohosts').insert({ room_id: roomId, email: e }).select().single()
      // 이미 지정된 이메일이면 그대로 둔다
      if (res.error && (res.error as { code?: string }).code === '23505') {
        return check(await sb.from('room_cohosts').select('*').eq('room_id', roomId).eq('email', e).single()) as RoomCohost
      }
      return check(res) as RoomCohost
    },
    async removeCohost(roomId, email) {
      check(await sb.from('room_cohosts').delete().eq('room_id', roomId).eq('email', email))
    },

    // ---------- 입장·참석자 ----------
    async joinRoom(code, nickname) {
      // 틀린 코드는 서버가 시도 기록을 남기고 null 을 돌려준다(예외로 던지면 기록이 되돌려지므로)
      const roomId = check(await sb.rpc('join_room', { p_code: code, p_nickname: nickname.trim() })) as string | null
      if (!roomId) throw new AppError('room_not_found')
      return { roomId }
    },
    async getMyMembership(roomId) {
      const me = await uid()
      return check(
        await sb.from('room_members').select('*').eq('room_id', roomId).eq('user_id', me).maybeSingle(),
      ) as RoomMember | null
    },
    async listMembers(roomId) {
      return check(await sb.from('room_members').select('*').eq('room_id', roomId).order('joined_at')) as RoomMember[]
    },
    async lookupRegistration(token) {
      return (check(await sb.rpc('registration_lookup', { p_token: token })) as RegistrationLookup | null) ?? null
    },
    async registerByToken(token, input) {
      return check(await sb.rpc('register_by_token', { p_token: token, p_registration: regPayload(input) })) as Participant
    },
    async getMyParticipant(roomId) {
      const me = await uid()
      return check(
        await sb.from('participants').select('*').eq('room_id', roomId).eq('user_id', me).maybeSingle(),
      ) as Participant | null
    },
    async deleteMyParticipant(roomId) {
      const me = await uid()
      check(await sb.from('participants').delete().eq('room_id', roomId).eq('user_id', me))
    },
    async listParticipants(roomId) {
      return check(await sb.from('participants').select('*').eq('room_id', roomId).order('created_at')) as Participant[]
    },
    async replaceRoster(roomId, rows) {
      check(await sb.from('rosters').delete().eq('room_id', roomId))
      if (rows.length === 0) return []
      return check(
        await sb
          .from('rosters')
          .insert(rows.map((r) => ({ ...r, room_id: roomId })))
          .select(),
      ) as RosterEntry[]
    },
    async listRoster(roomId) {
      return check(await sb.from('rosters').select('*').eq('room_id', roomId).order('created_at')) as RosterEntry[]
    },
    async purgePiiNow(roomId) {
      check(await sb.rpc('purge_pii_now', { p_room: roomId }))
    },

    // ---------- 관리자 통계 ----------
    async isStatsAdmin() {
      const { data, error } = await sb.rpc('is_stats_admin')
      return !error && data === true
    },
    async listRoomStats() {
      if (!(await backend.isStatsAdmin())) throw new AppError('not_allowed')
      return check(await sb.from('room_stats').select('*').order('created_at', { ascending: false }).limit(5000)) as RoomStat[]
    },

    // ---------- 경품 추첨 ----------
    async lookupPrize(token) {
      return (check(await sb.rpc('prize_lookup', { p_token: token })) as PrizeLookup | null) ?? null
    },
    async enterPrize(token, input) {
      return check(
        await sb.rpc('enter_prize', {
          p_token: token,
          p_entry: { org: input.org, dept: input.dept, name: input.name, phone: input.phone, consent: input.consent },
        }),
      ) as PrizeEntry
    },
    async getMyPrizeEntry(roomId) {
      const me = await uid()
      return check(await sb.from('prize_entries').select('*').eq('room_id', roomId).eq('user_id', me).maybeSingle()) as PrizeEntry | null
    },
    async deleteMyPrizeEntry(roomId) {
      const me = await uid()
      check(await sb.from('prize_entries').delete().eq('room_id', roomId).eq('user_id', me))
    },
    async listPrizeEntries(roomId) {
      return check(await sb.from('prize_entries').select('*').eq('room_id', roomId).order('created_at').limit(5000)) as PrizeEntry[]
    },
    async deletePrizeEntry(entryId) {
      check(await sb.from('prize_entries').delete().eq('id', entryId))
    },
    async listPrizeDraws(roomId) {
      return check(await sb.from('prize_draws').select('*').eq('room_id', roomId).order('drawn_at')) as PrizeDraw[]
    },
    async createPrizeDraw(draw) {
      return check(await sb.from('prize_draws').insert(draw).select().single()) as PrizeDraw
    },
    async updatePrizeDraw(id, patch) {
      return check(await sb.from('prize_draws').update({ winners: patch.winners }).eq('id', id).select().single()) as PrizeDraw
    },
    async deletePrizeDraw(id) {
      check(await sb.from('prize_draws').delete().eq('id', id))
    },

    // ---------- 핑·퐁·리플 ----------
    async listNodes(roomId, since) {
      let q = sb.from('nodes').select('*').eq('room_id', roomId)
      if (since) q = q.gt('updated_at', since)
      return check(await q.order('created_at').limit(5000)) as RallyNode[]
    },
    async createNode(input: NewNodeInput) {
      return check(
        await sb
          .from('nodes')
          .insert({
            room_id: input.room_id,
            type: input.type,
            parent_id: input.parent_id ?? null,
            content: input.content,
            attachments: input.attachments ?? [],
            meta: input.meta ?? {},
          })
          .select()
          .single(),
      ) as RallyNode
    },
    async updateNode(nodeId, patch: NodePatch) {
      const rows = check(await sb.from('nodes').update(patch).eq('id', nodeId).select()) as RallyNode[]
      return rows[0] ?? null
    },
    async uploadFile(roomId, file, opts) {
      const id = uuid()
      const ext = extensionOf(opts.name) || 'bin'
      const path = `${roomId}/${id}.${ext}`
      const up = await sb.storage.from(BUCKET).upload(path, file, {
        contentType: contentTypeFor(opts.name, file.type),
        cacheControl: '31536000',
        upsert: false,
      })
      if (up.error) fail(up.error)
      let thumbUrl: string | null = null
      if (opts.thumb) {
        const tpath = `${roomId}/thumb/${id}.jpg`
        const t = await sb.storage.from(BUCKET).upload(tpath, opts.thumb, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (!t.error) thumbUrl = sb.storage.from(BUCKET).getPublicUrl(tpath).data.publicUrl
      }
      return { url: sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl, thumb_url: thumbUrl }
    },

    // ---------- 퀵폴 ----------
    async castVote(nodeId, optionIds) {
      const me = await uid()
      check(
        await sb
          .from('poll_votes')
          .upsert({ node_id: nodeId, user_id: me, option_ids: optionIds }, { onConflict: 'node_id,user_id' }),
      )
    },
    async getMyVote(nodeId) {
      const me = await uid()
      return check(
        await sb.from('poll_votes').select('*').eq('node_id', nodeId).eq('user_id', me).maybeSingle(),
      ) as PollVote | null
    },
    async pollResults(nodeId) {
      return check(await sb.rpc('poll_results', { p_node: nodeId })) as PollResults
    },

    // ---------- 퐁 반응 ----------
    async toggleReaction(nodeId, kind) {
      return check(await sb.rpc('toggle_reaction', { p_node: nodeId, p_kind: kind })) as { mine: ReactionKind[]; reactions: ReactionCounts }
    },
    async reactionCounts(roomId, since) {
      return check(await sb.rpc('reaction_counts', { p_room: roomId, p_since: since ?? null })) as { at: string; counts: Record<string, ReactionCounts> }
    },
    async myReactions(roomId) {
      return (check(await sb.rpc('my_reactions', { p_room: roomId })) ?? {}) as Record<string, ReactionKind[]>
    },

    // ---------- 설문 ----------
    async listSurveyTemplates() {
      return check(await sb.from('survey_templates').select('*').order('updated_at', { ascending: false })) as SurveyTemplate[]
    },
    async getSurveyTemplate(id) {
      return check(await sb.from('survey_templates').select('*').eq('id', id).maybeSingle()) as SurveyTemplate | null
    },
    async saveSurveyTemplate(tpl) {
      const row = { title: tpl.title.trim(), description: tpl.description, questions: tpl.questions }
      if (tpl.id) {
        return check(await sb.from('survey_templates').update(row).eq('id', tpl.id).select().single()) as SurveyTemplate
      }
      return check(await sb.from('survey_templates').insert(row).select().single()) as SurveyTemplate
    },
    async deleteSurveyTemplate(id) {
      check(await sb.from('survey_templates').delete().eq('id', id))
    },
    async listRoomSurveys(roomId) {
      return check(await sb.from('room_surveys').select('*').eq('room_id', roomId).order('created_at')) as RoomSurvey[]
    },
    async attachSurvey(roomId, templateId, timing: SurveyTiming, anonymous) {
      const tpl = await backend.getSurveyTemplate(templateId)
      if (!tpl) throw new AppError('not_found', '설문 템플릿을 찾을 수 없어요.')
      const room = await backend.getRoom(roomId)
      const status = room?.status === 'live' && timing === 'pre' ? 'open' : 'ready'
      return check(
        await sb
          .from('room_surveys')
          .insert({
            room_id: roomId,
            template_id: tpl.id,
            title: tpl.title,
            description: tpl.description,
            questions: tpl.questions,
            timing,
            anonymous,
            status,
            opens_at: status === 'open' ? new Date().toISOString() : null,
          })
          .select()
          .single(),
      ) as RoomSurvey
    },
    async updateRoomSurvey(id, patch) {
      const extra: Record<string, string> = {}
      if (patch.status === 'open') extra.opens_at = new Date().toISOString()
      if (patch.status === 'closed') extra.closes_at = new Date().toISOString()
      return check(await sb.from('room_surveys').update({ ...patch, ...extra }).eq('id', id).select().single()) as RoomSurvey
    },
    async deleteRoomSurvey(id) {
      check(await sb.from('room_surveys').delete().eq('id', id))
    },
    async getMySurveyResponse(roomSurveyId) {
      const me = await uid()
      return check(
        await sb.from('survey_responses').select('*').eq('room_survey_id', roomSurveyId).eq('user_id', me).maybeSingle(),
      ) as SurveyResponse | null
    },
    async submitSurveyResponse(roomSurveyId, answers: Record<string, SurveyAnswer>) {
      const me = await uid()
      return check(
        await sb
          .from('survey_responses')
          .upsert({ room_survey_id: roomSurveyId, user_id: me, answers }, { onConflict: 'room_survey_id,user_id' })
          .select()
          .single(),
      ) as SurveyResponse
    },
    async surveyResults(roomSurveyId) {
      return check(await sb.rpc('survey_results', { p_survey: roomSurveyId })) as SurveyResultRow[]
    },

    // ---------- 만족도 조사 링크·문자 ----------
    async setSurveyLink(roomSurveyId, days) {
      // 닫을 때는 지난 시각을 넣는다(서버 트리거가 열 때 기한을 줄인다).
      const until = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : new Date(Date.now() - 1000).toISOString()
      return check(await sb.from('room_surveys').update({ link_until: until }).eq('id', roomSurveyId).select().single()) as RoomSurvey
    },
    async lookupSurveyLink(token) {
      return (check(await sb.rpc('survey_link_lookup', { p_token: token })) as SurveyLinkLookup | null) ?? null
    },
    async submitSurveyLink(token, answers) {
      return check(await sb.rpc('submit_survey_link', { p_token: token, p_answers: answers })) as SurveyResponse
    },
    async smsStatus() {
      try {
        const { data, error } = await sb.functions.invoke('send-survey-sms', { body: { mode: 'status' } })
        if (error || !data) return { configured: false, sender: null }
        return data as SmsStatus
      } catch {
        // 함수를 아직 배포하지 않았으면 직접 보내기만 쓴다.
        return { configured: false, sender: null }
      }
    },
    async sendSurveySms(input) {
      const { data, error } = await sb.functions.invoke('send-survey-sms', { body: input })
      if (error) {
        // 함수가 돌려준 { error: 코드 } 를 꺼내 화면 문구로 바꾼다.
        let code = 'sms_provider_error'
        const ctx = (error as { context?: Response }).context
        try {
          const body = ctx ? await ctx.json() : null
          if (body?.error) code = body.error
        } catch {
          /* 본문이 JSON 이 아니면 기본 문구 */
        }
        throw new AppError(code)
      }
      return data as SmsSendResult
    },

    // ---------- 핑 세트 ----------
    async listPingSets() {
      return check(await sb.from('ping_sets').select('*').order('updated_at', { ascending: false })) as PingSet[]
    },
    async getPingSet(id) {
      return check(await sb.from('ping_sets').select('*').eq('id', id).maybeSingle()) as PingSet | null
    },
    async savePingSet(set) {
      const row = { title: set.title.trim(), pings: set.pings }
      if (set.id) return check(await sb.from('ping_sets').update(row).eq('id', set.id).select().single()) as PingSet
      return check(await sb.from('ping_sets').insert(row).select().single()) as PingSet
    },
    async deletePingSet(id) {
      check(await sb.from('ping_sets').delete().eq('id', id))
    },
    async applyPingSet(roomId, items: PingSetItem[]) {
      check(await sb.rpc('apply_ping_set', { p_room: roomId, p_items: items }))
    },

    // ---------- 실시간(12.1) ----------
    subscribeRoom(roomId, { onEvent, onStatus }: SubscribeOptions) {
      let stopped = false
      onStatus?.('connecting')
      const relay =
        (table: RoomEvent['table']) =>
        (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
          if (payload.eventType === 'DELETE') return
          onEvent({ table, type: payload.eventType, record: payload.new } as unknown as RoomEvent)
        }
      // 주제 이름이 같으면 supabase-js 가 아직 정리 중인 이전 채널을 그대로 돌려줘서
      // 다시 구독할 때 'cannot add postgres_changes callbacks after subscribe()' 로 화면이 멈춘다.
      // 구독마다 고유한 이름을 쓴다(postgres_changes 는 이름과 상관없이 filter 로만 받는다).
      const channel = sb
        .channel(`room:${roomId}:${uuid()}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${roomId}` }, relay('rooms'))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'nodes', filter: `room_id=eq.${roomId}` }, relay('nodes'))
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'room_members', filter: `room_id=eq.${roomId}` },
          relay('room_members'),
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'room_surveys', filter: `room_id=eq.${roomId}` },
          relay('room_surveys'),
        )
        .subscribe((status) => {
          if (stopped) return
          if (status === 'SUBSCRIBED') onStatus?.('live')
          // 서버가 끊은 경우(CLOSED 포함)에도 5초 폴링으로 이어 가고, supabase-js 가 다시 붙으면 SUBSCRIBED 로 돌아온다.
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')
            onStatus?.(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'polling')
        })
      return {
        unsubscribe() {
          stopped = true
          void sb.removeChannel(channel)
        },
      }
    },
  }
  return backend
}
