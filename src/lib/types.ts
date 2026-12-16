// 설계서 2장(용어)과 10장(데이터 모델)을 그대로 옮긴 도메인 타입입니다.

export type RoomStatus = 'draft' | 'live' | 'closed'
/** 참석자 등록 폼: off(안 받음) → open(링크로 받는 중) → closed(마감) */
export type RegistrationStatus = 'off' | 'open' | 'closed'
export type NodeType = 'ping' | 'pong' | 'reply' | 'poll'
export type AttachmentKind = 'image' | 'file' | 'link'
export type SurveyTiming = 'pre' | 'live' | 'post'
export type SurveyStatus = 'ready' | 'open' | 'closed'
export type QuestionType = 'single' | 'multiple' | 'scale' | 'short' | 'long'
/** 퐁 이모지 반응 */
export type ReactionKind = 'like' | 'dislike' | 'heart' | 'laugh' | 'wow' | 'think'
export type ReactionCounts = Partial<Record<ReactionKind, number>>

/** 발표 화면 상태. 강사 제어판에서 바꾸면 발표 화면이 따라간다. */
export interface PresentState {
  view: 'board' | 'network'
  showQr: boolean
  /** 발표 화면에 띄울 설문 문항 */
  surveyShare: { roomSurveyId: string; questionId: string } | null
  /** 강사가 [참석자 등록]을 누르면 true: 입장한 교육생 화면에 등록 창을 띄운다 */
  regPrompt?: boolean
  /** 강사가 올린 공지. 교육생 화면 맨 위(핑 위)에 제목만 고정되고, 누르면 내용을 본다. */
  notice?: RoomNotice | null
}

export interface RoomNotice {
  title: string
  body: string
  /** 올리거나 고친 시각(ISO). 바뀌면 교육생 화면에서 '새 공지'로 표시한다. */
  at: string
}

export interface Room {
  id: string
  code: string | null
  title: string
  host_id: string
  status: RoomStatus
  registration: RegistrationStatus
  /** 참석자 등록 링크(/reg/:token)용 토큰 */
  reg_token: string
  collect_phone: boolean
  consent_version: number
  /** 동의 문안의 개인정보처리자(강사명 또는 주관 기관명) */
  controller_name: string
  /** 동의 문안의 문의처 */
  contact: string
  /** 휴대폰 번호 수집 목적 */
  phone_purpose: string
  /** 경품 추첨 사용 여부([관리]에서 켜면 [경품 추첨] 탭이 나타난다) */
  prize_enabled: boolean
  /** 경품 추첨 응모: off(안 받음) → open(받는 중) → closed(마감) */
  prize_entry: RegistrationStatus
  /** 경품 응모 링크(/p/:token)용 토큰 */
  prize_token: string
  /** 응모 폼에서 소속 기관을 받을지 */
  prize_collect_org: boolean
  active_ping_id: string | null
  present: PresentState
  /** 숨김 처리 등으로 교육생이 전체를 다시 불러와야 할 때 올라가는 번호 */
  moderation_rev: number
  started_at: string | null
  expires_at: string | null
  closed_at: string | null
  purge_content_at: string | null
  purge_pii_at: string | null
  created_at: string
  updated_at: string
}

/** 입장 전 코드로 조회하는 공개 정보 */
export interface RoomLookup {
  id: string
  title: string
  status: RoomStatus
  expires_at: string | null
  pre_survey: RoomSurvey | null
}

/** 참석자 등록 링크로 조회하는 공개 정보 */
export interface RegistrationLookup {
  room_id: string
  title: string
  room_status: RoomStatus
  registration: RegistrationStatus
  /** 강의가 진행 중일 때만 — 등록 후 바로 입장하도록 */
  code: string | null
  collect_phone: boolean
  consent_version: number
  controller_name: string
  contact: string
  phone_purpose: string
  purge_pii_at: string | null
  roster_orgs: string[]
  /** 경품 추첨을 켠 강의면 동의 문안에 추첨 목적을 함께 적는다 */
  prize_enabled?: boolean
}

export interface RoomMember {
  room_id: string
  user_id: string
  nickname: string
  color: string
  is_host: boolean
  joined_at: string
}

export interface Participant {
  id: string
  room_id: string
  user_id: string
  org: string
  dept: string
  name: string
  phone: string | null
  consent_version: number
  consent_required_at: string
  consent_optional_at: string | null
  roster_id: string | null
  created_at: string
}

export interface RosterEntry {
  id: string
  room_id: string
  org: string
  dept: string
  name: string
  phone_last4: string | null
}

export interface Attachment {
  kind: AttachmentKind
  url: string
  thumb_url?: string | null
  name: string
  mime?: string | null
  size?: number | null
  width?: number | null
  height?: number | null
}

export interface PollOption {
  id: string
  label: string
}

export interface PollMeta {
  options: PollOption[]
  multiple: boolean
  /** live: 투표 중에도 교육생에게 결과 공개 / after_close: 마감 후 공개(기본) */
  show_results: 'live' | 'after_close'
  status: 'ready' | 'open' | 'closed'
}

export interface RallyNode {
  id: string
  room_id: string
  ping_id: string | null
  parent_id: string | null
  type: NodeType
  author_id: string
  author_nickname: string
  is_host: boolean
  content: string
  attachments: Attachment[]
  meta: Partial<PollMeta> & Record<string, unknown>
  is_hidden: boolean
  is_closed: boolean
  sort_order: number
  /** 처음 포커스되어 교육생에게 공개된 시각 */
  opened_at: string | null
  created_at: string
  updated_at: string
}

export interface PollResults {
  total_voters: number
  counts: Record<string, number>
}

export interface PollVote {
  node_id: string
  user_id: string
  option_ids: string[]
  created_at: string
}

export interface SurveyQuestion {
  id: string
  type: QuestionType
  title: string
  description?: string
  required: boolean
  options?: string[]
  allowOther?: boolean
  maxSelect?: number | null
  scale?: { min: number; max: number; minLabel?: string; maxLabel?: string }
  maxLength?: number
}

export interface SurveyTemplate {
  id: string
  owner_id: string
  title: string
  description: string
  questions: SurveyQuestion[]
  updated_at: string
}

export interface RoomSurvey {
  id: string
  room_id: string
  template_id: string | null
  title: string
  description: string
  questions: SurveyQuestion[]
  timing: SurveyTiming
  anonymous: boolean
  status: SurveyStatus
  opens_at: string | null
  closes_at: string | null
  created_at: string
  /** 만족도 조사 링크(/s/:token). 서버가 정한다 */
  link_token?: string
  /** 링크로 응답을 받는 기한. null 이면 링크를 연 적 없음, 지난 시각이면 닫힘 */
  link_until?: string | null
}

/** 링크(/s/:token)로 연 설문: 응답자에게 보여 줄 공개 정보만 */
export interface SurveyLinkLookup {
  id: string
  title: string
  description: string
  questions: SurveyQuestion[]
  anonymous: boolean
  open: boolean
  link_until: string | null
  room_title: string
  controller_name: string
  contact: string
  mine: { answers: Record<string, SurveyAnswer>; submitted_at: string } | null
}

/** 문자 자동 발송(SOLAPI) 설정 상태 */
export interface SmsStatus {
  configured: boolean
  sender: string | null
  /** 데모 모드: 실제로 보내지 않는다 */
  demo?: boolean
}

export interface SmsSendInput {
  roomSurveyId: string
  message: string
  /** 강사가 직접 넣은 번호 */
  phones: string[]
  /** 등록 때 휴대폰 번호를 남긴 참석자에게도 보낸다 */
  includeParticipants: boolean
}

export interface SmsSendResult {
  requested: number
  accepted: number
  failed: number
  type: 'SMS' | 'LMS'
  failures: { to: string; reason: string }[]
}

export type SurveyAnswer = string | string[] | number | { choice: string; other?: string } | null

export interface SurveyResponse {
  id: string
  room_survey_id: string
  user_id: string
  answers: Record<string, SurveyAnswer>
  submitted_at: string
}

/** 강사용 결과: 익명 설문이면 respondent는 null */
export interface SurveyResultRow {
  id: string
  answers: Record<string, SurveyAnswer>
  submitted_at: string
  respondent: { nickname: string | null; org: string | null; dept: string | null; name: string | null } | null
}

export interface PingSetItem {
  type: 'ping' | 'poll'
  content: string
  attachments: Attachment[]
  meta?: Partial<PollMeta>
}

export interface PingSet {
  id: string
  owner_id: string
  title: string
  pings: PingSetItem[]
  updated_at: string
}

export interface HostProfile {
  id: string
  email: string
  isAnonymous: boolean
}

export interface RoomSummary extends Room {
  member_count: number
  ping_count: number
  pong_count: number
  /** owner: 내가 만든 강의, cohost: 보조 강사로 지정된 강의 */
  my_role: 'owner' | 'cohost'
}

/** 보조 강사: 주강사가 Google 이메일로 지정한다. 그 이메일로 로그인하면 강사와 같은 권한 */
export interface RoomCohost {
  room_id: string
  email: string
  added_at: string
}

/** 관리자 통계: 강의실 하나의 개설·참여 기록. 강의실이 지워져도 남는다. */
export interface RoomStat {
  room_id: string
  host_id: string | null
  host_email: string | null
  host_name: string | null
  title: string
  status: RoomStatus
  created_at: string
  started_at: string | null
  closed_at: string | null
  removed_at: string | null
  removed_reason: 'purged' | 'deleted' | null
  members: number
  registrations: number
  pings: number
  pongs: number
  poll_votes: number
  survey_responses: number
  prize_entries: number
}

export interface RegistrationInput {
  org: string
  dept: string
  name: string
  phone: string | null
  consent_required: boolean
  consent_optional: boolean
}

export interface CreateRoomInput {
  title: string
  ping_set_id?: string | null
  survey_template_ids?: { templateId: string; timing: SurveyTiming; anonymous: boolean }[]
}

export type RoomEvent =
  | { table: 'rooms'; type: 'UPDATE' | 'INSERT'; record: Room }
  | { table: 'nodes'; type: 'INSERT' | 'UPDATE'; record: RallyNode }
  | { table: 'room_members'; type: 'INSERT' | 'UPDATE'; record: RoomMember }
  | { table: 'room_surveys'; type: 'INSERT' | 'UPDATE'; record: RoomSurvey }

export type ConnectionState = 'connecting' | 'live' | 'polling' | 'offline'

// ---------------------------------------------------------------------------
// 경품 추첨
// ---------------------------------------------------------------------------

/** 응모 링크(/p/:token)로 조회하는 공개 정보 */
export interface PrizeLookup {
  room_id: string
  title: string
  room_status: RoomStatus
  prize_entry: RegistrationStatus
  collect_org: boolean
  controller_name: string
  contact: string
  purge_pii_at: string | null
}

/** 경품 응모자. 휴대폰 번호는 숫자만(01012345678) */
export interface PrizeEntry {
  id: string
  room_id: string
  user_id: string
  org: string
  dept: string
  name: string
  phone: string
  consent_at: string
  created_at: string
}

export interface PrizeEntryInput {
  org: string
  dept: string
  name: string
  phone: string
  consent: boolean
}

export type DrawMethod = 'lotto' | 'cards' | 'survival'
export type DrawProgress = 'manual' | 'auto'

/** 당첨 기록. 이름·번호는 화면용으로 가린 값만 남긴다(원본은 응모자 명단에서 entry_id 로 찾는다). */
export interface PrizeWinner {
  entry_id: string
  order: number
  name_masked: string
  last4: string
  status: 'won' | 'cancelled'
  /** 재추첨으로 뽑혔다면, 취소된 당첨자의 순번 */
  replacement_for?: number | null
}

export interface PrizeDraw {
  id: string
  room_id: string
  round_no: number
  label: string
  prize: string
  winner_count: number
  method: DrawMethod
  progress: DrawProgress
  exclude_prev: boolean
  pool_size: number
  winners: PrizeWinner[]
  drawn_at: string
}

export type NewPrizeDraw = Omit<PrizeDraw, 'id' | 'drawn_at'>
