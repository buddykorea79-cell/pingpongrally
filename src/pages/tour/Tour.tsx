import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowRight, BarChart3, Check, CircleDot, Eye, Lock, MonitorPlay, Play, RotateCcw, Smartphone, Square, UserCheck, Users } from 'lucide-react'
import type { RallyNode, ReactionKind } from '@/lib/types'
import { indexRally, pingLabel, rallyCount, type RallyIndex } from '@/lib/rally'
import { cn } from '@/lib/utils'
import { useDocumentTitle, useNow } from '@/lib/hooks'
import { Button, ButtonLink } from '@/components/ui/Button'
import { Avatar, Badge, LiveDot, Logo, LogoMark } from '@/components/ui/Display'
import { PongCard, type Viewer } from '@/components/rally/PongCard'
import { InlineComposer } from '@/components/rally/Composer'
import { RichText } from '@/components/rally/RichText'
import { AttachmentList } from '@/components/rally/Attachments'
import { PollBars, pollMeta } from '@/components/rally/Poll'
import { REACTIONS } from '@/lib/reactions'
import { buildTourState, maskName, TOUR_ABSENT, TOUR_HOST_ID, TOUR_ME, TOUR_MEMBERS, TOUR_PRE_SURVEY, TOUR_ROOM, type TourState } from '@/lib/tour/data'

type View = 'student' | 'host' | 'present' | 'people'

const VIEWS: { value: View; label: string; icon: ReactNode; caption: string }[] = [
  { value: 'student', label: '교육생 화면', icon: <Smartphone />, caption: '교육생 휴대폰·PC에 보이는 화면이에요. 퐁을 직접 써 보고, 리플과 이모지 반응도 눌러 보세요.' },
  { value: 'host', label: '강사 화면', icon: <CircleDot />, caption: '강사가 핑을 골라 띄우고 답을 살피는 화면이에요. [띄우기]를 누르면 교육생 화면도 함께 바뀌어요.' },
  { value: 'present', label: '발표 화면', icon: <MonitorPlay />, caption: '강의실 스크린에 띄우는 화면이에요. 지금 핑과 퐁이 크게 보이고, QR로 바로 입장할 수 있어요.' },
  { value: 'people', label: '참석자', icon: <Users />, caption: '입장한 교육생과 참석자 등록, 명단 대조, 사전 설문 결과를 한눈에 봐요.' },
]

/** 시간이 지나면 다른 교육생이 퐁을 보내는 것처럼 보여 준다 */
const LIVE_PONGS: { ping: number; nick: string; text: string }[] = [
  { ping: 3, nick: '하얀북극곰', text: '보고서 날짜를 작년 기준으로 써서 결재 직전에 발견했어요.' },
  { ping: 3, nick: '주황고양이', text: '숫자 합계가 안 맞았어요. 표는 꼭 다시 계산해 봐야 해요.' },
  { ping: 3, nick: '보라문어', text: '요약하면서 반대 의견을 빼 버려서 회의 분위기가 달라졌어요.' },
  { ping: 1, nick: '회색늑대', text: '출장 결과 보고서 쓰기 ㅎㅎ' },
  { ping: 3, nick: '노란해바라기', text: '민원인 이름을 다른 사람으로 바꿔 쓴 적이 있어요. 꼭 대조해야 해요.' },
]

/** 둘러보기: 로그인 없이 가상 강의로 교육생·강사·발표·참석자 화면을 오가며 써 본다. 아무것도 저장하지 않는다. */
export default function Tour() {
  useDocumentTitle('둘러보기')
  const [view, setView] = useState<View>('student')
  const [state, setState] = useState<TourState>(() => buildTourState())
  const [mine, setMine] = useState<Record<string, ReactionKind[]>>({})
  const [myVote, setMyVote] = useState<Record<string, string>>({})
  const [liveStep, setLiveStep] = useState(0)
  const now = useNow(20_000)

  const memberOf = useMemo(() => {
    const m = new Map<string, string>()
    for (const x of TOUR_MEMBERS) m.set(x.userId, x.color)
    m.set(TOUR_ME.userId, TOUR_ME.color)
    return m
  }, [])
  const colorOf = useCallback((id: string) => memberOf.get(id), [memberOf])

  // ---------- 동작: 모두 이 화면의 상태만 바꾼다 ----------
  const add = useCallback((n: Pick<RallyNode, 'type' | 'content' | 'parent_id' | 'ping_id' | 'author_id' | 'author_nickname' | 'is_host'>) => {
    const t = new Date().toISOString()
    const node: RallyNode = {
      ...n,
      id: `u${Math.random().toString(36).slice(2, 9)}`,
      room_id: TOUR_ROOM.id,
      attachments: [],
      meta: {},
      is_hidden: false,
      is_closed: false,
      sort_order: 0,
      opened_at: null,
      created_at: t,
      updated_at: t,
    }
    setState((s) => ({ ...s, nodes: [...s.nodes, node] }))
    return node
  }, [])

  const sendPong = useCallback(
    async (ping: RallyNode, text: string) => {
      add({ type: 'pong', content: text, parent_id: ping.id, ping_id: ping.id, author_id: TOUR_ME.userId, author_nickname: TOUR_ME.nickname, is_host: false })
    },
    [add],
  )
  const replyAs = useCallback(
    (asHost: boolean) => async (pong: RallyNode, text: string) => {
      add({
        type: 'reply',
        content: text,
        parent_id: pong.id,
        ping_id: pong.ping_id,
        author_id: asHost ? TOUR_HOST_ID : TOUR_ME.userId,
        author_nickname: asHost ? '강사' : TOUR_ME.nickname,
        is_host: asHost,
      })
    },
    [add],
  )
  const onEdit = useCallback(async (node: RallyNode, content: string) => {
    setState((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === node.id ? { ...n, content, updated_at: new Date().toISOString() } : n)) }))
  }, [])
  const onDelete = useCallback((node: RallyNode) => {
    setState((s) => ({ ...s, nodes: s.nodes.filter((n) => n.id !== node.id && n.parent_id !== node.id) }))
  }, [])
  const onToggleHidden = useCallback((node: RallyNode) => {
    setState((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === node.id ? { ...n, is_hidden: !n.is_hidden } : n)) }))
  }, [])
  const onReact = useCallback(
    (pong: RallyNode, kind: ReactionKind) => {
      const had = (mine[pong.id] ?? []).includes(kind)
      setMine((m) => ({ ...m, [pong.id]: had ? (m[pong.id] ?? []).filter((k) => k !== kind) : [...(m[pong.id] ?? []), kind] }))
      setState((s) => {
        const cur = { ...(s.reactions[pong.id] ?? {}) }
        cur[kind] = Math.max(0, (cur[kind] ?? 0) + (had ? -1 : 1))
        return { ...s, reactions: { ...s.reactions, [pong.id]: cur } }
      })
    },
    [mine],
  )
  const focus = (id: string) => setState((s) => ({ ...s, activeId: id, nodes: s.nodes.map((n) => (n.id === id && !n.opened_at ? { ...n, opened_at: new Date().toISOString() } : n)) }))
  const setPollStatus = (id: string, status: 'ready' | 'open' | 'closed') =>
    setState((s) => ({ ...s, nodes: s.nodes.map((n) => (n.id === id ? { ...n, meta: { ...n.meta, status }, is_closed: status === 'closed' } : n)) }))
  const vote = (pollId: string, optionId: string) => {
    setMyVote((v) => ({ ...v, [pollId]: optionId }))
  }
  const reset = () => {
    setState(buildTourState())
    setMine({})
    setMyVote({})
    setLiveStep(0)
  }

  // ---------- 다른 교육생이 보내는 것처럼: 18초마다 하나씩 ----------
  useEffect(() => {
    if (liveStep >= LIVE_PONGS.length) return
    const t = window.setTimeout(() => {
      const item = LIVE_PONGS[liveStep]
      const m = TOUR_MEMBERS.find((x) => x.nickname === item.nick)!
      setState((s) => {
        const ping = s.nodes.filter((n) => n.type === 'ping' || n.type === 'poll').sort((a, b) => a.sort_order - b.sort_order)[item.ping - 1]
        if (!ping) return s
        const at = new Date().toISOString()
        const node: RallyNode = {
          id: `live${liveStep}`,
          room_id: TOUR_ROOM.id,
          ping_id: ping.id,
          parent_id: ping.id,
          type: 'pong',
          author_id: m.userId,
          author_nickname: m.nickname,
          is_host: false,
          content: item.text,
          attachments: [],
          meta: {},
          is_hidden: false,
          is_closed: false,
          sort_order: 0,
          opened_at: null,
          created_at: at,
          updated_at: at,
        }
        return { ...s, nodes: [...s.nodes, node], reactions: { ...s.reactions, [node.id]: {} } }
      })
      setLiveStep((x) => x + 1)
    }, 18_000)
    return () => window.clearTimeout(t)
  }, [liveStep])

  const pollResults = (poll: RallyNode) => {
    const base = state.pollCounts[poll.id] ?? {}
    const mv = myVote[poll.id]
    const counts = { ...base }
    if (mv) counts[mv] = (counts[mv] ?? 0) + 1
    return { total_voters: (state.pollVoters[poll.id] ?? 0) + (mv ? 1 : 0), counts }
  }

  const ctx: ViewCtx = {
    state,
    now,
    colorOf,
    mine,
    myVote,
    onReact,
    onEdit,
    onDelete,
    onToggleHidden,
    sendPong,
    replyAs,
    focus,
    setPollStatus,
    vote,
    pollResults,
  }
  const current = VIEWS.find((v) => v.value === view)!

  return (
    <div className="min-h-dvh bg-bg">
      {/* 상단: 둘러보기 안내 */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-[1240px] items-center gap-3 px-4 py-2.5 sm:px-6">
          <Link to="/" aria-label="처음 화면" className="shrink-0">
            <Logo size="sm" className="hidden sm:inline-flex" />
            <LogoMark className="size-6 sm:hidden" />
          </Link>
          <span className="hidden h-4 w-px bg-line-strong sm:block" />
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-fg-2">
            <span className="rounded-full bg-ping-50 px-2 py-0.5 text-[12px] text-ping-700 dark:bg-ping-950/60 dark:text-ping-300">둘러보기</span>
            <span className="hidden truncate md:inline">가상 강의예요. 무엇을 눌러도 다른 사람에게 보이거나 저장되지 않아요.</span>
          </span>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="sm" icon={<RotateCcw className="size-3.5 stroke-[1.6]" />} onClick={reset}>
              <span className="hidden sm:inline">처음 상태로</span>
            </Button>
            <ButtonLink to="/host" size="sm" iconRight={<ArrowRight className="size-3.5 stroke-[1.6]" />}>
              내 강의 열기
            </ButtonLink>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1240px] px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
        {/* 강의 제목 + 화면 고르기 */}
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="eyebrow flex items-center gap-2">
              <LiveDot className="size-1.5" /> 진행 중인 가상 강의 · 입장 코드 <span className="font-mono text-fg-2">{TOUR_ROOM.code}</span>
            </p>
            <h1 className="mt-2 text-[24px] font-light leading-snug tracking-[-0.03em] text-fg sm:text-[30px]">{TOUR_ROOM.title}</h1>
          </div>
          <div role="tablist" aria-label="화면 고르기" className="scrollbar-none -mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            {VIEWS.map((v) => {
              const on = v.value === view
              return (
                <button
                  key={v.value}
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    setView(v.value)
                    window.scrollTo({ top: 0 })
                  }}
                  className={cn(
                    'flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-[14px] transition [&_svg]:size-4 [&_svg]:stroke-[1.5]',
                    on ? 'bg-inverse text-on-inverse' : 'text-fg-2 ring-1 ring-inset ring-line hover:text-fg hover:ring-line-strong',
                  )}
                >
                  {v.icon}
                  {v.label}
                </button>
              )
            })}
          </div>
        </div>
        <p className="mt-4 max-w-[760px] text-[14px] leading-relaxed text-fg-3">{current.caption}</p>

        <div className="mt-6 animate-fade-in" key={view}>
          {view === 'student' && <StudentView ctx={ctx} />}
          {view === 'host' && <HostView ctx={ctx} />}
          {view === 'present' && <PresentView ctx={ctx} />}
          {view === 'people' && <PeopleView />}
        </div>

        {/* 마무리 안내 */}
        <section className="mt-16 flex flex-col items-start justify-between gap-5 rounded-2xl bg-surface p-6 ring-1 ring-line sm:flex-row sm:items-center sm:p-8">
          <div>
            <h2 className="text-[20px] font-light tracking-[-0.02em] text-fg">내 강의에서 바로 써 보세요</h2>
            <p className="mt-1.5 text-[14px] leading-relaxed text-fg-3">Google 계정으로 로그인하면 1분 안에 강의를 열고 입장 코드·QR을 받을 수 있어요.</p>
          </div>
          <ButtonLink to="/host" size="lg" iconRight={<ArrowRight className="size-4 stroke-[1.6]" />}>
            강의 열기
          </ButtonLink>
        </section>
      </div>
    </div>
  )
}

interface ViewCtx {
  state: TourState
  now: number
  colorOf: (id: string) => string | undefined
  mine: Record<string, ReactionKind[]>
  myVote: Record<string, string>
  onReact: (pong: RallyNode, kind: ReactionKind) => void
  onEdit: (node: RallyNode, content: string) => Promise<void>
  onDelete: (node: RallyNode) => void
  onToggleHidden: (node: RallyNode) => void
  sendPong: (ping: RallyNode, text: string) => Promise<void>
  replyAs: (asHost: boolean) => (pong: RallyNode, text: string) => Promise<void>
  focus: (id: string) => void
  setPollStatus: (id: string, status: 'ready' | 'open' | 'closed') => void
  vote: (pollId: string, optionId: string) => void
  pollResults: (poll: RallyNode) => { total_voters: number; counts: Record<string, number> }
}

// ---------------------------------------------------------------------------
// 교육생 화면
// ---------------------------------------------------------------------------
function StudentView({ ctx }: { ctx: ViewCtx }) {
  const { state } = ctx
  const idx = useMemo(() => indexRally(state.nodes), [state.nodes])
  // 교육생에게는 한 번이라도 띄운 핑만 보인다
  const openPings = idx.pings.filter((p) => p.opened_at || p.id === state.activeId)
  const [viewId, setViewId] = useState<string | null>(null)
  const ping = openPings.find((p) => p.id === (viewId ?? state.activeId)) ?? openPings[openPings.length - 1]
  const viewer: Viewer = { userId: TOUR_ME.userId, isHost: false }
  const reply = useMemo(() => ctx.replyAs(false), [ctx])
  if (!ping) return null
  const pongs = [...(idx.pongsByPing.get(ping.id) ?? [])].reverse()

  return (
    <div className="mx-auto max-w-[640px] lg:grid lg:max-w-none lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start lg:gap-6">
      <aside className="mb-4 lg:sticky lg:top-20 lg:mb-0">
        <h2 className="eyebrow mb-3 px-1">
          핑 목록 <span className="tabular ml-1 text-fg-2">{openPings.length}</span>
        </h2>
        <PingList pings={openPings} idx={idx} selectedId={ping.id} activeId={state.activeId} onPick={(id) => setViewId(id === state.activeId ? null : id)} />
      </aside>

      <main className="min-w-0 space-y-4">
        <PingHero ping={ping} idx={idx} isFocus={ping.id === state.activeId} />
        {ping.type === 'poll' ? (
          <div className="rounded-2xl bg-surface p-5 ring-1 ring-line">
            <TourPoll ping={ping} ctx={ctx} />
          </div>
        ) : (
          <>
            <div className="rounded-2xl bg-surface p-3 ring-1 ring-line">
              <div className="mb-2 flex items-center gap-2 px-1 text-[12.5px] text-fg-3">
                <Avatar name={TOUR_ME.nickname} color={TOUR_ME.color} size="xs" /> {TOUR_ME.nickname}(으)로 퐁 보내기
              </div>
              <InlineComposer key={ping.id} placeholder="이 핑에 대한 내 생각을 적어 보세요" onSubmit={(t) => ctx.sendPong(ping, t)} />
            </div>
            <div className="space-y-3">
              {pongs.map((p) => (
                <PongCard
                  key={p.id}
                  pong={p}
                  replies={idx.repliesByPong.get(p.id) ?? []}
                  colorOf={ctx.colorOf}
                  viewer={viewer}
                  canWrite
                  onReply={reply}
                  onEdit={ctx.onEdit}
                  onDelete={ctx.onDelete}
                  now={ctx.now}
                  fresh={p.author_id === TOUR_ME.userId || p.id.startsWith('live')}
                  reactions={state.reactions[p.id]}
                  myReactions={ctx.mine[p.id]}
                  onReact={ctx.onReact}
                />
              ))}
            </div>
          </>
        )}
      </main>
    </div>
  )
}

function PingList({ pings, idx, selectedId, activeId, onPick, host, onFocus }: { pings: RallyNode[]; idx: RallyIndex; selectedId: string; activeId: string; onPick: (id: string) => void; host?: boolean; onFocus?: (id: string) => void }) {
  return (
    <ol className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:block lg:space-y-2 lg:overflow-visible lg:px-0 lg:pb-0">
      {pings.map((p, i) => {
        const selected = p.id === selectedId
        const live = p.id === activeId
        const poll = p.type === 'poll'
        const c = rallyCount(idx, p.id)
        const status = poll ? pollMeta(p).status : null
        return (
          <li key={p.id} className="relative w-[250px] shrink-0 lg:w-auto">
            <button
              onClick={() => onPick(p.id)}
              aria-current={selected ? 'true' : undefined}
              className={cn('relative w-full overflow-hidden rounded-xl bg-surface p-3.5 pl-4 text-left ring-1 ring-inset transition', selected ? 'ring-fg' : 'ring-line hover:ring-line-strong', host && 'pr-20')}
            >
              {live && <span className={cn('absolute inset-y-0 left-0 w-0.5', poll ? 'bg-poll-500' : 'bg-ping-500')} />}
              <span className="flex items-center gap-2 text-[11.5px]">
                <span className="font-mono text-fg-3">{String(i + 1).padStart(2, '0')}</span>
                <span className={poll ? 'text-poll-600 dark:text-poll-300' : 'text-ping-600 dark:text-ping-300'}>{pingLabel(idx, p)}</span>
                {live && (
                  <span className="flex items-center gap-1 text-ping-600 dark:text-ping-300">
                    <LiveDot tone="ping" className="size-1.5" /> 지금
                  </span>
                )}
                {host && !p.opened_at && !live && <span className="text-fg-3">· 아직 안 띄움</span>}
              </span>
              <span className="mt-1.5 line-clamp-2 block text-[14px] leading-snug">{p.content}</span>
              <span className="mt-1.5 block text-xs text-fg-3">
                {poll ? (status === 'open' ? '투표 중' : status === 'closed' ? '투표 마감' : '투표 시작 전') : `퐁 ${c.pongs} · 리플 ${c.replies}`}
              </span>
            </button>
            {host && onFocus && !live && (
              <button
                onClick={() => onFocus(p.id)}
                className="absolute right-2.5 top-2.5 flex h-7 items-center gap-1 rounded-md bg-surface-3 px-2.5 text-[12px] text-fg-2 transition hover:bg-inverse hover:text-on-inverse"
              >
                <Play className="size-3 stroke-[1.8]" /> 띄우기
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function PingHero({ ping, idx, isFocus, host }: { ping: RallyNode; idx: RallyIndex; isFocus: boolean; host?: boolean }) {
  const poll = ping.type === 'poll'
  const c = rallyCount(idx, ping.id)
  return (
    <section key={ping.id} className={cn('relative animate-pop-in overflow-hidden rounded-2xl bg-surface px-5 pb-5 pt-5 ring-1 sm:px-6', isFocus ? (poll ? 'ring-poll-300 dark:ring-poll-800' : 'ring-ping-300 dark:ring-ping-800') : 'ring-line')}>
      <div className="flex flex-wrap items-center gap-2">
        {isFocus ? (
          <span className={cn('inline-flex items-center gap-1.5 text-xs', poll ? 'text-poll-600 dark:text-poll-300' : 'text-ping-600 dark:text-ping-300')}>
            <span className={cn('size-1.5 animate-pulse rounded-full', poll ? 'bg-poll-500' : 'bg-ping-500')} /> {host ? '교육생 화면에 띄운' : '지금 다루는'} {poll ? '퀵폴' : '핑'}
          </span>
        ) : (
          <span className="text-xs text-fg-3">{host && !ping.opened_at ? '아직 띄우지 않은' : '지난'} {poll ? '퀵폴' : '핑'}</span>
        )}
        <span className="text-xs text-fg-3">· {pingLabel(idx, ping)}</span>
      </div>
      <RichText text={ping.content} className="mt-3 text-[20px] font-light leading-[1.55] tracking-[-0.02em] sm:text-[22px]" />
      {ping.attachments.length > 0 && <AttachmentList items={ping.attachments} className="mt-4" />}
      {!poll && (
        <div className="mt-4 flex items-center gap-3 text-[13px] text-fg-3">
          <span>퐁 {c.pongs}</span>
          <span className="h-3 w-px bg-line-strong" />
          <span>리플 {c.replies}</span>
        </div>
      )}
    </section>
  )
}

function TourPoll({ ping, ctx, host }: { ping: RallyNode; ctx: ViewCtx; host?: boolean }) {
  const meta = pollMeta(ping)
  const voted = ctx.myVote[ping.id]
  const [editing, setEditing] = useState(false)
  const results = ctx.pollResults(ping)
  if (host || meta.status === 'closed' || (voted && !editing)) {
    return (
      <div className="space-y-4">
        {meta.status === 'ready' && !host ? (
          <p className="text-[14px] text-fg-3">강사가 투표를 시작하면 고를 수 있어요.</p>
        ) : (
          <PollBars meta={meta} results={results} mine={voted ? [voted] : []} />
        )}
        {!host && meta.status === 'open' && (
          <button className="text-[13px] text-poll-600 hover:underline dark:text-poll-300" onClick={() => setEditing(true)}>
            투표 바꾸기
          </button>
        )}
      </div>
    )
  }
  if (meta.status === 'ready') return <p className="text-[14px] text-fg-3">강사가 투표를 시작하면 고를 수 있어요.</p>
  return (
    <div className="space-y-2.5">
      {meta.options.map((o) => (
        <button
          key={o.id}
          onClick={() => {
            ctx.vote(ping.id, o.id)
            setEditing(false)
          }}
          className={cn(
            'flex h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-[15px] ring-1 ring-inset transition',
            voted === o.id ? 'bg-poll-50 ring-poll-400 dark:bg-poll-950/50' : 'bg-surface-2 ring-line hover:ring-poll-300',
          )}
        >
          <span className={cn('flex size-5 items-center justify-center rounded-full ring-1 ring-inset', voted === o.id ? 'bg-poll-500 text-white ring-poll-500' : 'ring-line-strong')}>
            {voted === o.id && <Check className="size-3 stroke-[3]" />}
          </span>
          {o.label}
        </button>
      ))}
      <p className="pt-1 text-[13px] text-fg-3">보기를 누르면 바로 투표돼요. 결과는 실시간으로 공개되는 퀵폴이에요.</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 강사 화면
// ---------------------------------------------------------------------------
function HostView({ ctx }: { ctx: ViewCtx }) {
  const { state } = ctx
  const idx = useMemo(() => indexRally(state.nodes, { includeHidden: true }), [state.nodes])
  const [selId, setSelId] = useState<string | null>(null)
  const ping = idx.pings.find((p) => p.id === (selId ?? state.activeId)) ?? idx.pings[0]
  const viewer: Viewer = { userId: TOUR_HOST_ID, isHost: true }
  const reply = useMemo(() => ctx.replyAs(true), [ctx])
  const totals = useMemo(() => {
    const pongs = state.nodes.filter((n) => n.type === 'pong').length
    const replies = state.nodes.filter((n) => n.type === 'reply').length
    const reacts = Object.values(state.reactions).reduce((s, r) => s + Object.values(r).reduce((a, b) => a + (b ?? 0), 0), 0)
    return { pongs, replies, reacts }
  }, [state])
  if (!ping) return null
  const pongs = [...(idx.pongsByPing.get(ping.id) ?? [])].reverse()
  const meta = ping.type === 'poll' ? pollMeta(ping) : null

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="참여 중" value={TOUR_MEMBERS.length} sub="명" />
        <MiniStat label="퐁" value={totals.pongs} tone="text-pong-500" />
        <MiniStat label="리플" value={totals.replies} tone="text-reply-500" />
        <MiniStat label="이모지 반응" value={totals.reacts} />
      </div>

      <div className="lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-6">
        <aside className="mb-4 lg:sticky lg:top-20 lg:mb-0">
          <h2 className="eyebrow mb-3 px-1">
            핑 목록 <span className="tabular ml-1 text-fg-2">{idx.pings.length}</span>
          </h2>
          <PingList
            pings={idx.pings}
            idx={idx}
            selectedId={ping.id}
            activeId={state.activeId}
            onPick={(id) => setSelId(id)}
            host
            onFocus={(id) => {
              ctx.focus(id)
              setSelId(id)
            }}
          />
          <p className="mt-3 px-1 text-[12.5px] leading-relaxed text-fg-3">[띄우기]를 누른 뒤 [교육생 화면]이나 [발표 화면]으로 가 보세요. 같은 핑으로 바뀌어 있어요.</p>
        </aside>

        <main className="min-w-0 space-y-4">
          <PingHero ping={ping} idx={idx} isFocus={ping.id === state.activeId} host />
          <div className="flex flex-wrap items-center gap-2">
            {ping.id !== state.activeId && (
              <Button size="sm" icon={<Play className="size-3.5 stroke-[1.8]" />} onClick={() => ctx.focus(ping.id)}>
                교육생 화면에 띄우기
              </Button>
            )}
            {meta && meta.status === 'ready' && (
              <Button size="sm" variant="secondary" icon={<BarChart3 className="size-3.5" />} onClick={() => ctx.setPollStatus(ping.id, 'open')}>
                투표 시작
              </Button>
            )}
            {meta && meta.status === 'open' && (
              <Button size="sm" variant="secondary" icon={<Square className="size-3.5" />} onClick={() => ctx.setPollStatus(ping.id, 'closed')}>
                투표 마감
              </Button>
            )}
            {meta && meta.status === 'closed' && (
              <Button size="sm" variant="secondary" icon={<Play className="size-3.5" />} onClick={() => ctx.setPollStatus(ping.id, 'open')}>
                다시 열기
              </Button>
            )}
            {!meta && <span className="text-[12.5px] text-fg-3">퐁의 ⋯ 메뉴에서 숨기기, 퐁 아래에서 강사 리플을 달 수 있어요.</span>}
          </div>

          {meta ? (
            <div className="rounded-2xl bg-surface p-5 ring-1 ring-line">
              <TourPoll ping={ping} ctx={ctx} host />
            </div>
          ) : pongs.length === 0 ? (
            <div className="rounded-2xl px-5 py-10 text-center text-[14px] text-fg-3 ring-1 ring-inset ring-line">아직 퐁이 없어요. 띄우면 교육생의 답이 여기에 쌓여요.</div>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {pongs.map((p) => (
                <PongCard
                  key={p.id}
                  pong={p}
                  replies={idx.repliesByPong.get(p.id) ?? []}
                  colorOf={ctx.colorOf}
                  viewer={viewer}
                  canWrite
                  onReply={reply}
                  onEdit={ctx.onEdit}
                  onDelete={ctx.onDelete}
                  onToggleHidden={ctx.onToggleHidden}
                  now={ctx.now}
                  reactions={state.reactions[p.id]}
                />
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  )
}

function MiniStat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-surface p-4 ring-1 ring-line">
      <p className="text-[12.5px] text-fg-3">{label}</p>
      <p className={cn('tabular mt-2 text-[26px] font-light leading-none tracking-tight text-fg', tone)}>
        {value}
        {sub && <span className="ml-1 text-[13px] text-fg-3">{sub}</span>}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 발표 화면(강의실 스크린)
// ---------------------------------------------------------------------------
function PresentView({ ctx }: { ctx: ViewCtx }) {
  const { state } = ctx
  const idx = useMemo(() => indexRally(state.nodes), [state.nodes])
  const ping = idx.byId.get(state.activeId)
  const joinUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/tour`
  if (!ping) return null
  const pongs = [...(idx.pongsByPing.get(ping.id) ?? [])].reverse().slice(0, 9)
  const poll = ping.type === 'poll'

  return (
    <div className="overflow-hidden rounded-2xl bg-[#07080c] text-white ring-1 ring-black/40">
      {/* 스크린 윗줄 */}
      <div className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-3.5 sm:px-8">
        <LogoMark mono className="size-6" />
        <span className="truncate text-[14px] text-white/70">{TOUR_ROOM.title}</span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-[13px] text-white/50">
          <LiveDot className="size-1.5" /> {TOUR_MEMBERS.length}명 참여
        </span>
      </div>

      <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_240px] lg:gap-10">
        <div className="min-w-0">
          <p className={cn('flex items-center gap-2 text-[13px] tracking-wide', poll ? 'text-poll-300' : 'text-ping-400')}>
            <span className={cn('size-1.5 rounded-full', poll ? 'bg-poll-400' : 'bg-ping-500')} />
            {pingLabel(idx, ping)}
          </p>
          <RichText text={ping.content} className="mt-3 text-[24px] font-extralight leading-[1.4] tracking-[-0.03em] sm:text-[34px]" />

          <div className="mt-8">
            {poll ? (
              <PollBars meta={pollMeta(ping)} results={ctx.pollResults(ping)} tone="dark" />
            ) : pongs.length === 0 ? (
              <p className="text-[15px] text-white/40">퐁을 기다리는 중…</p>
            ) : (
              <div className="columns-1 gap-3 sm:columns-2 xl:columns-3 [&>*]:mb-3">
                {pongs.map((p) => {
                  const r = state.reactions[p.id] ?? {}
                  const top = REACTIONS.filter((x) => (r[x.kind] ?? 0) > 0).slice(0, 2)
                  const reps = idx.repliesByPong.get(p.id)?.length ?? 0
                  return (
                    <article key={p.id} className="break-inside-avoid animate-pop-in rounded-xl bg-white/[0.05] p-4 ring-1 ring-inset ring-white/[0.07]">
                      <p className="flex items-center gap-2 text-[12.5px] text-white/50">
                        <span className="size-2 rounded-full" style={{ background: ctx.colorOf(p.author_id) ?? '#5A68F8' }} />
                        {p.author_nickname}
                      </p>
                      <p className="mt-2 text-[15.5px] leading-relaxed text-white/90">{p.content}</p>
                      {(top.length > 0 || reps > 0) && (
                        <p className="mt-3 flex items-center gap-3 text-[12px] text-white/45">
                          {top.map((x) => (
                            <span key={x.kind}>
                              {x.emoji} {r[x.kind]}
                            </span>
                          ))}
                          {reps > 0 && <span className="text-reply-300/80">리플 {reps}</span>}
                        </p>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* QR 입장 */}
        <aside className="flex flex-row items-center gap-5 rounded-2xl bg-white/[0.04] p-5 ring-1 ring-inset ring-white/[0.07] lg:flex-col lg:items-stretch lg:self-start">
          <div className="shrink-0 rounded-xl bg-white p-3">
            <QRCodeSVG value={joinUrl} size={180} level="M" marginSize={0} className="h-auto w-[104px] lg:w-full" />
          </div>
          <div>
            <p className="text-[12.5px] text-white/50">입장 코드</p>
            <p className="tabular mt-1 font-mono text-[30px] font-light tracking-[0.12em] text-white">{TOUR_ROOM.code}</p>
            <p className="mt-2 text-[12.5px] leading-relaxed text-white/45">휴대폰 카메라로 QR을 비추면 바로 입장해요. (둘러보기 QR은 이 페이지로 연결돼요)</p>
          </div>
        </aside>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 참석자
// ---------------------------------------------------------------------------
function PeopleView() {
  const registered = TOUR_MEMBERS.filter((m) => m.reg)
  const matched = registered.filter((m) => m.matched).length
  const s = TOUR_PRE_SURVEY
  const maxQ1 = Math.max(...s.q1.rows.map((r) => r[1]))
  const maxQ2 = Math.max(...s.q2.dist)
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat label="입장" value={TOUR_MEMBERS.length} sub="명" />
        <MiniStat label="참석자 등록" value={registered.length} sub="명" tone="text-pong-500" />
        <MiniStat label="명단과 맞음" value={matched} sub="명" tone="text-reply-500" />
        <MiniStat label="명단에 있지만 미입장" value={TOUR_ABSENT.length} sub="명" tone="text-ping-500" />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <h3 className="text-[15px] text-fg">참석자</h3>
            <span className="text-[12.5px] text-fg-3">이름은 가운데를 가려서 보여요</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[13.5px]">
              <thead className="text-[12px] text-fg-3">
                <tr className="border-b border-line">
                  <th className="px-5 py-2.5 font-normal">닉네임</th>
                  <th className="px-3 py-2.5 font-normal">기관 · 부서</th>
                  <th className="px-3 py-2.5 font-normal">이름</th>
                  <th className="px-5 py-2.5 text-right font-normal">출석 확인</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {TOUR_MEMBERS.map((m) => (
                  <tr key={m.userId}>
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2.5 text-fg">
                        <Avatar name={m.nickname} color={m.color} size="sm" />
                        {m.nickname}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-fg-2">{m.reg ? `${m.reg[0]} · ${m.reg[1]}` : <span className="text-fg-3">등록 안 함</span>}</td>
                    <td className="px-3 py-2.5 text-fg-2">{m.reg ? maskName(m.reg[2]) : '—'}</td>
                    <td className="px-5 py-2.5 text-right">
                      {m.reg ? (
                        m.matched ? (
                          <Badge tone="reply" size="sm" icon={<UserCheck />}>
                            명단 확인
                          </Badge>
                        ) : (
                          <Badge tone="warning" size="sm">
                            명단에 없음
                          </Badge>
                        )
                      ) : (
                        <Badge size="sm">익명 참여</Badge>
                      )}
                    </td>
                  </tr>
                ))}
                {TOUR_ABSENT.map(([org, dept, name]) => (
                  <tr key={name} className="text-fg-3">
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span className="size-7 rounded-full ring-1 ring-dashed ring-line-strong" />
                        미입장
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {org} · {dept}
                    </td>
                    <td className="px-3 py-2.5">{maskName(name)}</td>
                    <td className="px-5 py-2.5 text-right">
                      <Badge tone="outline" size="sm" icon={<Lock />}>
                        명단만 있음
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl bg-surface p-5 ring-1 ring-line">
            <div className="flex items-baseline justify-between">
              <h3 className="text-[15px] text-fg">{s.title}</h3>
              <span className="text-[12.5px] text-fg-3">사전 설문 · {s.responses}명 응답</span>
            </div>
            <p className="mt-4 text-[13.5px] text-fg-2">{s.q1.title}</p>
            <div className="mt-3 space-y-2">
              {s.q1.rows.map(([label, n]) => (
                <div key={label} className="flex items-center gap-3 text-[13px]">
                  <span className="w-24 shrink-0 text-fg-2">{label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3">
                    <span className={cn('block h-full rounded-full', n === maxQ1 ? 'bg-pong-500' : 'bg-pong-200 dark:bg-pong-800')} style={{ width: `${(n / s.responses) * 100}%` }} />
                  </span>
                  <span className="tabular w-6 text-right text-fg-3">{n}</span>
                </div>
              ))}
            </div>
            <p className="mt-6 text-[13.5px] text-fg-2">{s.q2.title}</p>
            <div className="mt-3 flex items-end gap-4">
              <p className="tabular text-[34px] font-extralight leading-none text-fg">
                {s.q2.avg}
                <span className="ml-1 text-[13px] text-fg-3">/ 5</span>
              </p>
              <div className="flex h-12 flex-1 items-end gap-1.5">
                {s.q2.dist.map((n, i) => (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <span className={cn('w-full rounded-sm', n === maxQ2 ? 'bg-poll-500' : 'bg-poll-200 dark:bg-poll-800')} style={{ height: `${(n / maxQ2) * 36}px` }} />
                    <span className="text-[10.5px] text-fg-3">{i + 1}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="rounded-2xl p-5 text-[13px] leading-relaxed text-fg-3 ring-1 ring-inset ring-line">
            <p className="flex items-center gap-2 text-fg-2">
              <Eye className="size-4 stroke-[1.5]" /> 실제 강의에서는
            </p>
            <p className="mt-2">참석자는 등록 링크로 미리 이름·기관을 적고, 강의 당일 같은 휴대폰으로 입장하면 자동으로 이어져요. 등록 정보는 강의 종료 7일 뒤 자동으로 지워져요.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
