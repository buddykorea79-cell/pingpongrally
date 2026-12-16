import type {
  Attachment,
  ConnectionState,
  CreateRoomInput,
  NewPrizeDraw,
  Participant,
  PingSet,
  PingSetItem,
  PollResults,
  PollVote,
  PrizeDraw,
  PrizeEntry,
  PrizeEntryInput,
  PrizeLookup,
  RallyNode,
  ReactionCounts,
  ReactionKind,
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
  SurveyLinkLookup,
  SmsStatus,
  SmsSendInput,
  SmsSendResult,
} from '../types'

export interface Session {
  userId: string
  email: string | null
  isAnonymous: boolean
}

export interface NewNodeInput {
  room_id: string
  type: RallyNode['type']
  parent_id?: string | null
  content: string
  attachments?: Attachment[]
  meta?: RallyNode['meta']
}

export type NodePatch = Partial<Pick<RallyNode, 'content' | 'attachments' | 'meta' | 'is_hidden' | 'is_closed' | 'sort_order'>>

export type RoomPatch = Partial<
  Pick<
    Room,
    | 'title'
    | 'registration'
    | 'collect_phone'
    | 'controller_name'
    | 'contact'
    | 'phone_purpose'
    | 'active_ping_id'
    | 'present'
    | 'prize_enabled'
    | 'prize_entry'
    | 'prize_collect_org'
  >
>

export interface RoomSubscription {
  unsubscribe(): void
}

export interface SubscribeOptions {
  onEvent: (event: RoomEvent) => void
  onStatus?: (state: ConnectionState) => void
}

/**
 * 화면은 이 인터페이스만 알고, 실제 구현은 Supabase(운영) 또는 데모(브라우저 안) 중 하나다.
 * 권한은 Supabase 쪽 RLS가 최종적으로 막는다. 데모 구현은 같은 규칙을 흉내만 낸다.
 */
export interface Backend {
  readonly mode: 'supabase' | 'demo'

  // ---------- 인증 ----------
  getSession(): Promise<Session | null>
  onAuthChange(cb: (session: Session | null) => void): () => void
  /** 강사: Google 로그인(가입 겸용). 운영에서는 Google 화면으로 이동했다가 redirectPath로 돌아온다. */
  signInWithGoogle(redirectPath: string): Promise<void>
  signInAnonymously(captchaToken?: string): Promise<Session>
  signOut(): Promise<void>

  // ---------- 강의실 ----------
  listMyRooms(): Promise<RoomSummary[]>
  createRoom(input: CreateRoomInput): Promise<Room>
  getRoom(roomId: string): Promise<Room | null>
  updateRoom(roomId: string, patch: RoomPatch): Promise<Room>
  deleteRoom(roomId: string): Promise<void>
  startRoom(roomId: string): Promise<Room>
  extendRoom(roomId: string, hours: number): Promise<Room>
  closeRoom(roomId: string): Promise<Room>
  lookupRoom(code: string): Promise<RoomLookup | null>

  // ---------- 보조 강사 ----------
  /** 지금 로그인한 사람이 이 강의의 강사(주강사 또는 보조 강사)인지 */
  isRoomHost(roomId: string): Promise<boolean>
  listCohosts(roomId: string): Promise<RoomCohost[]>
  /** 주강사만. Google 이메일 */
  addCohost(roomId: string, email: string): Promise<RoomCohost>
  removeCohost(roomId: string, email: string): Promise<void>

  // ---------- 입장·참석자 ----------
  joinRoom(code: string, nickname: string): Promise<{ roomId: string }>
  getMyMembership(roomId: string): Promise<RoomMember | null>
  listMembers(roomId: string): Promise<RoomMember[]>
  /** 참석자 등록 링크(/reg/:token) */
  lookupRegistration(token: string): Promise<RegistrationLookup | null>
  registerByToken(token: string, input: RegistrationInput): Promise<Participant>
  getMyParticipant(roomId: string): Promise<Participant | null>
  deleteMyParticipant(roomId: string): Promise<void>
  listParticipants(roomId: string): Promise<Participant[]>
  replaceRoster(roomId: string, rows: Omit<RosterEntry, 'id' | 'room_id'>[]): Promise<RosterEntry[]>
  listRoster(roomId: string): Promise<RosterEntry[]>
  purgePiiNow(roomId: string): Promise<void>

  // ---------- 경품 추첨 ----------
  /** 응모 링크(/p/:token) */
  lookupPrize(token: string): Promise<PrizeLookup | null>
  enterPrize(token: string, input: PrizeEntryInput): Promise<PrizeEntry>
  getMyPrizeEntry(roomId: string): Promise<PrizeEntry | null>
  deleteMyPrizeEntry(roomId: string): Promise<void>
  /** 강사: 응모자 명단 */
  listPrizeEntries(roomId: string): Promise<PrizeEntry[]>
  deletePrizeEntry(entryId: string): Promise<void>
  /** 강사: 추첨 차수 기록 */
  listPrizeDraws(roomId: string): Promise<PrizeDraw[]>
  createPrizeDraw(draw: NewPrizeDraw): Promise<PrizeDraw>
  updatePrizeDraw(id: string, patch: Pick<PrizeDraw, 'winners'>): Promise<PrizeDraw>
  deletePrizeDraw(id: string): Promise<void>

  // ---------- 핑·퐁·리플 ----------
  listNodes(roomId: string, since?: string | null): Promise<RallyNode[]>
  createNode(input: NewNodeInput): Promise<RallyNode>
  /** 숨김 처리처럼 결과를 더 볼 수 없게 되면 null */
  updateNode(nodeId: string, patch: NodePatch): Promise<RallyNode | null>
  uploadFile(roomId: string, file: Blob, opts: { name: string; thumb?: Blob | null }): Promise<{ url: string; thumb_url: string | null }>

  // ---------- 퀵폴 ----------
  castVote(nodeId: string, optionIds: string[]): Promise<void>
  getMyVote(nodeId: string): Promise<PollVote | null>
  pollResults(nodeId: string): Promise<PollResults>

  // ---------- 퐁 반응 ----------
  /** 이모지 하나를 켜거나 끈다. 실시간 메시지는 생기지 않고, 다른 화면은 reactionCounts 로 따라온다. */
  toggleReaction(nodeId: string, kind: ReactionKind): Promise<{ mine: ReactionKind[]; reactions: ReactionCounts }>
  /** 강의의 퐁별 반응 개수. since 를 주면 그 뒤에 바뀐 것만. at 은 서버 시각 */
  reactionCounts(roomId: string, since?: string | null): Promise<{ at: string; counts: Record<string, ReactionCounts> }>
  /** 이 강의에서 내가 고른 반응 { nodeId: [kind] } */
  myReactions(roomId: string): Promise<Record<string, ReactionKind[]>>

  // ---------- 설문 ----------
  listSurveyTemplates(): Promise<SurveyTemplate[]>
  getSurveyTemplate(id: string): Promise<SurveyTemplate | null>
  saveSurveyTemplate(tpl: Pick<SurveyTemplate, 'title' | 'description' | 'questions'> & { id?: string }): Promise<SurveyTemplate>
  deleteSurveyTemplate(id: string): Promise<void>
  listRoomSurveys(roomId: string): Promise<RoomSurvey[]>
  attachSurvey(roomId: string, templateId: string, timing: SurveyTiming, anonymous: boolean): Promise<RoomSurvey>
  updateRoomSurvey(id: string, patch: Partial<Pick<RoomSurvey, 'status' | 'timing' | 'anonymous' | 'title' | 'description' | 'questions'>>): Promise<RoomSurvey>
  deleteRoomSurvey(id: string): Promise<void>
  getMySurveyResponse(roomSurveyId: string): Promise<SurveyResponse | null>
  submitSurveyResponse(roomSurveyId: string, answers: Record<string, SurveyAnswer>): Promise<SurveyResponse>
  surveyResults(roomSurveyId: string): Promise<SurveyResultRow[]>

  // ---------- 만족도 조사 링크·문자 ----------
  /** 강사: 링크로 응답 받기. days 동안 열고(서버가 최대 14일·파기 시각 전까지로 줄임), 0 이면 닫는다 */
  setSurveyLink(roomSurveyId: string, days: number): Promise<RoomSurvey>
  /** 링크(/s/:token)로 설문 조회. 링크를 연 적 없으면 null */
  lookupSurveyLink(token: string): Promise<SurveyLinkLookup | null>
  submitSurveyLink(token: string, answers: Record<string, SurveyAnswer>): Promise<SurveyResponse>
  /** 문자 자동 발송이 설정돼 있는지 */
  smsStatus(): Promise<SmsStatus>
  sendSurveySms(input: SmsSendInput): Promise<SmsSendResult>

  // ---------- 핑 세트 ----------
  listPingSets(): Promise<PingSet[]>
  getPingSet(id: string): Promise<PingSet | null>
  savePingSet(set: { id?: string; title: string; pings: PingSetItem[] }): Promise<PingSet>
  deletePingSet(id: string): Promise<void>
  applyPingSet(roomId: string, items: PingSetItem[]): Promise<void>

  // ---------- 관리자 통계 ----------
  /** 지금 로그인한 계정이 통계 관리자(지정한 Google 계정)인지 */
  isStatsAdmin(): Promise<boolean>
  /** 관리자: 모든 강의의 개설·참여 기록(파기·삭제된 강의 포함) */
  listRoomStats(): Promise<RoomStat[]>

  // ---------- 실시간 ----------
  subscribeRoom(roomId: string, opts: SubscribeOptions): RoomSubscription
}
