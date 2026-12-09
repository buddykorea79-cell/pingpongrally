// 둘러보기(/tour)용 가상 강의 데이터.
// 서버·브라우저 저장소를 전혀 쓰지 않고 코드에 박혀 있어서 지워지거나 만료되지 않는다.
// 사람·기관 이름은 모두 가상이다.
import type { Attachment, PollMeta, RallyNode, ReactionCounts } from '@/lib/types'

export const TOUR_ROOM = {
  id: 'tour-room',
  title: '생성형 AI로 일하는 법 — 공공 실무 워크숍',
  code: '777777',
  host: '강사',
}

/** 둘러보기에서 '나'로 쓰는 교육생 */
export const TOUR_ME = { userId: 'tour-me', nickname: '나(둘러보기)', color: '#0EA5E9' }
export const TOUR_HOST_ID = 'tour-host'

export interface TourMember {
  userId: string
  nickname: string
  color: string
  /** 참석자 등록 정보: [기관, 부서, 이름] */
  reg?: [string, string, string]
  /** 강사가 올린 명단과 맞춰졌는지 */
  matched?: boolean
  joinedMin: number
}

export const TOUR_MEMBERS: TourMember[] = (
  [
  { nickname: '초록펭귄', color: '#15B596', reg: ['행정안전부', '디지털정부국', '김민준'], matched: true },
  { nickname: '파란고래', color: '#5A68F8', reg: ['서울특별시', '정보화담당관', '이서연'], matched: true },
  { nickname: '노란해바라기', color: '#F2A516', reg: ['경기도청', '민원봉사과', '박지훈'], matched: true },
  { nickname: '빨간여우', color: '#E5484D', reg: ['핑퐁교육원', '교육운영팀', '최유진'], matched: true },
  { nickname: '보라문어', color: '#9157FB', reg: ['국민건강보험공단', '빅데이터실', '정하늘'], matched: true },
  { nickname: '하얀북극곰', color: '#0EA5E9', reg: ['행정안전부', '공공데이터정책과', '강도윤'], matched: true },
  { nickname: '주황고양이', color: '#F97316', reg: ['서울특별시', '예산담당관', '윤서아'], matched: true },
  { nickname: '분홍돌고래', color: '#D946EF', reg: ['경기도청', '법무담당관', '임지호'], matched: true },
  { nickname: '회색늑대', color: '#6366F1' },
  { nickname: '연두개구리', color: '#22A06B', reg: ['핑퐁교육원', '연구개발팀', '한예린'], matched: true },
  { nickname: '하늘다람쥐', color: '#14B8A6', reg: ['국민건강보험공단', '정보보호부', '오승우'], matched: true },
  { nickname: '은빛수달', color: '#5A68F8', reg: ['세종특별자치시', '스마트도시과', '서지안'], matched: false },
  { nickname: '검은표범', color: '#FF6A3D' },
  { nickname: '민트토끼', color: '#15B596', reg: ['행정안전부', '정보보호정책과', '신가은'], matched: false },
  ] as Omit<TourMember, 'userId' | 'joinedMin'>[]
).map((m, i) => ({ ...m, userId: `tour-${i}`, joinedMin: 1 + i }))

/** 명단에는 있지만 아직 입장하지 않은 사람 */
export const TOUR_ABSENT: [string, string, string][] = [
  ['세종특별자치시', '자치행정과', '문태호'],
  ['행정안전부', '정보보호정책과', '배수빈'],
]

const SHEET_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
<rect width="640" height="400" fill="#F7F8FA"/>
<rect x="32" y="32" width="576" height="336" rx="18" fill="#fff" stroke="#E6E9EF" stroke-width="2"/>
<rect x="32" y="32" width="576" height="56" rx="18" fill="#1E8E54"/><rect x="32" y="70" width="576" height="18" fill="#1E8E54"/>
<text x="60" y="68" font-family="sans-serif" font-size="22" font-weight="700" fill="#fff">주간 업무 취합.xlsx</text>
${[0, 1, 2, 3, 4, 5]
  .map(
    (r) =>
      `<rect x="56" y="${108 + r * 40}" width="528" height="30" rx="6" fill="${r === 0 ? '#EEF0F4' : r % 2 ? '#fff' : '#FAFBFC'}" stroke="#EEF0F4"/>` +
      [0, 1, 2, 3]
        .map(
          (c) =>
            `<rect x="${70 + c * 130}" y="${118 + r * 40}" width="${r === 0 ? 70 : 40 + ((r * 37 + c * 23) % 60)}" height="10" rx="5" fill="${r === 0 ? '#959DAD' : c === 3 ? (r % 3 === 0 ? '#E5484D' : '#15B596') : '#C1C7D2'}"/>`,
        )
        .join(''),
  )
  .join('')}
</svg>`
const SHEET_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SHEET_SVG)}`

export interface TourState {
  nodes: RallyNode[]
  activeId: string
  reactions: Record<string, ReactionCounts>
  /** 퀵폴 id → 보기 id → 표 수(내 표 제외) */
  pollCounts: Record<string, Record<string, number>>
  pollVoters: Record<string, number>
}

const MIN = 60_000

/** 처음 열 때마다 '지금' 기준으로 시각을 맞춘 가상 강의를 만든다 */
export function buildTourState(nowMs = Date.now()): TourState {
  const started = nowMs - 48 * MIN
  const iso = (t: number) => new Date(t).toISOString()
  const nodes: RallyNode[] = []
  let seq = 0
  const byNick = (nick: string) => TOUR_MEMBERS.find((m) => m.nickname === nick)!

  const mk = (n: Partial<RallyNode> & Pick<RallyNode, 'type' | 'content'>, at: number): RallyNode => {
    const id = `t${++seq}`
    const node: RallyNode = {
      id,
      room_id: TOUR_ROOM.id,
      ping_id: n.ping_id ?? id,
      parent_id: n.parent_id ?? null,
      type: n.type,
      author_id: n.author_id ?? TOUR_HOST_ID,
      author_nickname: n.author_nickname ?? '강사',
      is_host: n.is_host ?? true,
      content: n.content,
      attachments: n.attachments ?? [],
      meta: n.meta ?? {},
      is_hidden: false,
      is_closed: n.is_closed ?? false,
      sort_order: n.sort_order ?? 0,
      opened_at: n.opened_at ?? null,
      created_at: iso(at),
      updated_at: iso(at),
    }
    nodes.push(node)
    return node
  }
  const pong = (ping: RallyNode, nick: string, content: string, at: number, attachments: Attachment[] = []) => {
    const m = byNick(nick)
    return mk({ type: 'pong', content, ping_id: ping.id, parent_id: ping.id, author_id: m.userId, author_nickname: nick, is_host: false, attachments }, at)
  }
  const reply = (p: RallyNode, nick: string | null, content: string, at: number) => {
    const m = nick ? byNick(nick) : null
    return mk({ type: 'reply', content, ping_id: p.ping_id, parent_id: p.id, author_id: m?.userId ?? TOUR_HOST_ID, author_nickname: nick ?? '강사', is_host: !nick }, at)
  }

  const p1 = mk(
    {
      type: 'ping',
      content: '우리 업무에서 가장 먼저 자동화하고 싶은 일은 무엇인가요?\n한 가지만 구체적으로 적어 주세요.',
      sort_order: 1,
      opened_at: iso(started + 6 * MIN),
    },
    started,
  )
  const poll1Meta: PollMeta = {
    options: [
      { id: 'o1', label: '매일 쓴다' },
      { id: 'o2', label: '주 2~3회' },
      { id: 'o3', label: '한 달에 몇 번' },
      { id: 'o4', label: '거의 안 쓴다' },
    ],
    multiple: false,
    show_results: 'live',
    status: 'open',
  }
  const p2 = mk({ type: 'poll', content: '생성형 AI를 업무에 얼마나 자주 쓰시나요?', sort_order: 2, opened_at: iso(started + 19 * MIN), meta: { ...poll1Meta } }, started + 1000)
  const p3 = mk(
    {
      type: 'ping',
      content: 'AI가 만든 초안을 그대로 쓰면 안 되는 이유, 직접 겪은 사례를 나눠 주세요.',
      sort_order: 3,
      opened_at: iso(started + 31 * MIN),
    },
    started + 2000,
  )
  mk({ type: 'ping', content: '오늘 배운 프롬프트 중 내일 바로 써 볼 것 하나를 적어 주세요.', sort_order: 4 }, started + 3000)
  mk(
    {
      type: 'poll',
      content: '오늘 실습 난이도는 어땠나요?',
      sort_order: 5,
      meta: {
        options: [
          { id: 'o1', label: '쉬웠다' },
          { id: 'o2', label: '적당했다' },
          { id: 'o3', label: '어려웠다' },
        ],
        multiple: false,
        show_results: 'live',
        status: 'ready',
      },
    },
    started + 4000,
  )

  const s1 = started + 7 * MIN
  const g1 = pong(p1, '초록펭귄', '매주 취합하는 엑셀 보고서 정리요! 부서마다 양식이 달라서 매번 손으로 맞추고 있어요.', s1, [
    { kind: 'image', url: SHEET_IMAGE, thumb_url: SHEET_IMAGE, name: '주간 업무 취합.png', mime: 'image/svg+xml', width: 640, height: 400 },
  ])
  reply(g1, '파란고래', '@초록펭귄 저도요. 서식 통일이 제일 힘들어요.', s1 + 2 * MIN)
  reply(g1, null, '@초록펭귄 3교시 실습에서 표 정리 프롬프트를 같이 만들어 봐요.', s1 + 4 * MIN)
  const g2 = pong(p1, '노란해바라기', '민원 답변 초안이요. 비슷한 질문이 계속 반복돼서 유형별 틀을 만들어 두고 싶어요.', s1 + 40_000)
  reply(g2, '빨간여우', '@노란해바라기 개인정보는 꼭 지우고 넣어야겠죠?', s1 + 3 * MIN)
  reply(g2, '노란해바라기', '@빨간여우 네, 그래서 가명 처리 규칙부터 정하려고요.', s1 + 5 * MIN)
  pong(p1, '보라문어', '회의록 요약! 녹취 듣고 정리하는 데 매번 두 시간씩 걸립니다.', s1 + 70_000)
  const g4 = pong(p1, '하얀북극곰', '보도자료를 쉬운 우리말로 바꾸는 일이요. 어려운 행정 용어가 너무 많아요.', s1 + 100_000, [
    { kind: 'link', url: 'https://www.korean.go.kr', name: '국립국어원' },
  ])
  reply(g4, '분홍돌고래', '@하얀북극곰 쉬운 말 사전을 같이 넣어 주면 결과가 훨씬 좋아요.', s1 + 6 * MIN)
  pong(p1, '주황고양이', '예산 집행 내역을 항목별로 분류하는 일. 매달 말이면 야근이에요.', s1 + 130_000)
  pong(p1, '분홍돌고래', '법령 개정 전후 비교표 만들기', s1 + 150_000)
  pong(p1, '은빛수달', '공문 수신 목록 정리와 담당자 배정 자동화', s1 + 200_000)

  const s3 = started + 32 * MIN
  const h1 = pong(p3, '연두개구리', '통계 수치를 그럴듯하게 지어내더라고요. 출처를 물어보니 존재하지 않는 보고서였어요.', s3)
  reply(h1, '하늘다람쥐', '@연두개구리 출처 링크를 같이 달라고 하고, 꼭 직접 열어 봐야겠네요.', s3 + 2 * MIN)
  reply(h1, '은빛수달', '@연두개구리 저도 법 조항 번호가 틀린 적이 있어요.', s3 + 3 * MIN)
  reply(h1, null, '@연두개구리 좋은 사례예요. 다음 시간에 ‘근거 확인 프롬프트’로 다뤄 볼게요.', s3 + 5 * MIN)
  pong(p3, '검은표범', '우리 기관 말투랑 달라서 결국 처음부터 다시 고쳐 썼어요.', s3 + 50_000)
  const h3 = pong(p3, '민트토끼', '내부 자료를 무심코 붙여 넣을 뻔했어요. 보안 교육이 같이 필요합니다.', s3 + 90_000)
  reply(h3, '초록펭귄', '@민트토끼 공감해요. 붙여 넣기 전에 체크리스트가 있으면 좋겠어요.', s3 + 4 * MIN)
  pong(p3, '초록펭귄', '결재하는 사람이 결국 책임지니까, 검토 없이 쓰면 안 된다고 생각해요.', s3 + 2 * MIN)
  pong(p3, '파란고래', '없는 외부 링크를 만들어 내서 눌러 보니 404였어요.', s3 + 3 * MIN)
  pong(p3, '빨간여우', '맞춤법은 완벽한데 내용이 미묘하게 틀려서 더 위험했어요.', s3 + 5 * MIN)

  // 반응: 퐁 순서대로 적당히 나눠 준다
  const pattern: ReactionCounts[] = [
    { like: 6, heart: 2 },
    { like: 4, think: 2 },
    { like: 3, laugh: 2 },
    { heart: 3, like: 2 },
    { laugh: 4, like: 1 },
    { like: 2 },
    { think: 2, like: 1 },
    { wow: 5, think: 3 },
    { laugh: 3 },
    { like: 7, heart: 2 },
    { think: 4 },
    { wow: 2, like: 2 },
    { like: 3, think: 2 },
  ]
  const reactions: Record<string, ReactionCounts> = {}
  nodes
    .filter((n) => n.type === 'pong')
    .forEach((n, i) => {
      reactions[n.id] = { ...pattern[i % pattern.length] }
    })

  return {
    nodes,
    activeId: p3.id,
    reactions,
    pollCounts: { [p2.id]: { o1: 3, o2: 5, o3: 4, o4: 2 } },
    pollVoters: { [p2.id]: 14 },
  }
}

/** 사전 설문 요약(참석자 탭) */
export const TOUR_PRE_SURVEY = {
  title: '사전 수준 진단',
  responses: 12,
  q1: { title: '생성형 AI를 업무에 써 본 적이 있나요?', rows: [['자주 쓴다', 3], ['몇 번 써 봤다', 6], ['써 본 적 없다', 3]] as [string, number][] },
  q2: { title: '생성형 AI 활용에 얼마나 자신 있나요?', avg: 2.9, dist: [1, 3, 5, 2, 1] },
}

/** 이름 가운데를 가린다: 김민준 → 김*준 */
export function maskName(name: string) {
  if (name.length <= 1) return name
  if (name.length === 2) return `${name[0]}*`
  return name[0] + '*'.repeat(name.length - 2) + name[name.length - 1]
}
