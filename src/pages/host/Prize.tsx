import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { Download, Eye, EyeOff, Gift, Hand, Play, RefreshCw, RotateCcw, Search, Trash2, Trophy, UserCheck, Users, Zap } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { DrawMethod, DrawProgress, PrizeDraw, Room } from '@/lib/types'
import { useDocumentTitle, useNow } from '@/lib/hooks'
import { errorMessage } from '@/lib/errors'
import { eligiblePool, LOTTO_MAX, METHODS, participantsToEntries, pickWinners, recommendMethod, toPerson, toWinner, type DrawEntry } from '@/lib/prize'
import { cn, formatClock, formatPhoneDigits } from '@/lib/utils'
import { HostShell } from '@/components/layout/HostShell'
import { RoomHeader } from '@/components/host/RoomHeader'
import { Button } from '@/components/ui/Button'
import { Badge, Stat } from '@/components/ui/Display'
import { BallLoader, Callout, EmptyState, useToast } from '@/components/ui/Feedback'
import { Checkbox, Segmented, Switch } from '@/components/ui/Controls'
import { Field, Input } from '@/components/ui/Field'
import { useConfirm } from '@/components/ui/Overlay'

const Stage = lazy(() => import('@/components/prize/Stage').then((m) => ({ default: m.Stage })))
const RedrawReveal = lazy(() => import('@/components/prize/Stage').then((m) => ({ default: m.RedrawReveal })))

type Tab = 'entries' | 'draw' | 'results'
type Speed = 'normal' | 'fast'
interface Settings {
  sound: boolean
  speed: Speed
  progress: DrawProgress
}
const SETTINGS_KEY = 'ppr-prize-settings'
/** 추첨에서 뺄 참석자(강사·운영진 등). 강의별로 이 브라우저에 저장한다. */
const excludedKey = (roomId: string) => `ppr-prize-excluded:${roomId}`
const loadExcluded = (roomId?: string): Set<string> => {
  if (!roomId) return new Set()
  try {
    const v = JSON.parse(localStorage.getItem(excludedKey(roomId)) || '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}
const loadSettings = (): Settings => {
  try {
    return { sound: true, speed: 'normal', progress: 'manual', ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Partial<Settings>) }
  } catch {
    return { sound: true, speed: 'normal', progress: 'manual' }
  }
}

const maskDigits = (d: string) => formatPhoneDigits(d).replace(/-(\d{3,4})-/, (_, m: string) => `-${'*'.repeat(m.length)}-`)
const phoneText = (d: string, full: boolean) => (d ? (full ? formatPhoneDigits(d) : maskDigits(d)) : '—')

export default function Prize() {
  const { id } = useParams()
  const toast = useToast()
  const confirm = useConfirm()
  const now = useNow(60_000)
  const [room, setRoom] = useState<Room | null | undefined>(undefined)
  const [entries, setEntries] = useState<DrawEntry[]>([])
  const [draws, setDraws] = useState<PrizeDraw[]>([])
  const [tab, setTab] = useState<Tab>('entries')
  const [settings, setSettingsState] = useState<Settings>(loadSettings)
  const [stage, setStage] = useState<PrizeDraw | null>(null)
  const [redraw, setRedraw] = useState<{ draw: PrizeDraw; order: number; nameMasked: string; last4: string } | null>(null)
  const [showPhone, setShowPhone] = useState(false)
  const [excluded, setExcludedState] = useState<Set<string>>(() => loadExcluded(id))
  useEffect(() => setExcludedState(loadExcluded(id)), [id])
  const setExcluded = (next: Set<string>) => {
    setExcludedState(next)
    if (id) localStorage.setItem(excludedKey(id), JSON.stringify([...next]))
  }
  useDocumentTitle(room ? `경품 추첨 · ${room.title}` : '경품 추첨')

  const setSettings = (p: Partial<Settings>) =>
    setSettingsState((s) => {
      const next = { ...s, ...p }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
      return next
    })

  const load = useCallback(async () => {
    if (!id) return
    try {
      const r = await backend.getRoom(id)
      setRoom(r)
      if (!r) return
      // 추첨 대상 = 이 강의에 참석자 등록한 사람
      const [ps, d] = await Promise.all([backend.listParticipants(id), backend.listPrizeDraws(id)])
      setEntries(participantsToEntries(ps))
      setDraws(d)
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
      setRoom((r) => r ?? null)
    }
  }, [id, toast])

  useEffect(() => {
    void load()
    // 추첨 무대가 열려 있을 때는 새로 불러오지 않는다
    const t = window.setInterval(() => document.visibilityState === 'visible' && !stage && void load(), 10_000)
    return () => clearInterval(t)
  }, [load, stage])

  const people = useMemo(() => entries.map(toPerson), [entries])
  const wonIds = useMemo(() => new Set(draws.flatMap((d) => d.winners.filter((w) => w.status === 'won').map((w) => w.entry_id))), [draws])
  const totalWon = wonIds.size
  // 추첨에 넣을 사람 = 등록 참석자 − 제외로 고른 사람
  const drawPeople = useMemo(() => people.filter((p) => !excluded.has(p.id)), [people, excluded])
  const excludedCount = people.length - drawPeople.length

  if (room === undefined) return <HostShell wide bare><BallLoader className="min-h-[60dvh]" /></HostShell>
  if (!room) return <HostShell><EmptyState title="강의를 찾을 수 없어요" /></HostShell>
  const r = room

  async function exportWinners() {
    const ok = await confirm({
      title: '당첨자 명단을 내려받아요',
      description: '모든 차수의 당첨자(불참·재추첨 기록 포함)가 성명·소속·휴대폰 번호와 함께 들어가요.',
      body: (
        <p className="rounded-2xl bg-warning-soft p-4 text-[13px] leading-relaxed text-fg-2 ring-1 ring-inset ring-warning/30">
          휴대폰 번호는 {showPhone ? <b>전체가 표시돼요</b> : '가운데가 가려진 채로 저장돼요'}. 경품 발송에 전체 번호가 필요하면 [번호 전체 보기]를 켠 뒤 내려받으세요.
        </p>
      ),
      confirmText: '확인하고 내려받기',
    })
    if (!ok) return
    const { downloadPrizeWinners } = await import('@/lib/export/excel')
    await downloadPrizeWinners(r, draws, entries, { fullPhone: showPhone })
  }

  async function doRedraw(d: PrizeDraw, order: number) {
    const w = d.winners.find((x) => x.order === order)
    if (!w) return
    const ok = await confirm({
      title: `${d.label} ${order}번 당첨자를 취소하고 다시 뽑을까요?`,
      description: `${w.name_masked}(${w.last4}) 님은 ‘불참·취소’로 기록되고, 이 차수 당첨자${d.exclude_prev ? '와 다른 차수 당첨자' : ''}를 뺀 등록 참석자 중에서 1명을 새로 뽑아요.`,
      confirmText: '취소하고 재추첨',
    })
    if (!ok) return
    try {
      const pool = eligiblePool(drawPeople, draws, d.exclude_prev, d.id)
      if (!pool.length) throw new Error('다시 뽑을 수 있는 참석자가 없어요.')
      const [pick] = pickWinners(pool, 1)
      const nextOrder = Math.max(...d.winners.map((x) => x.order)) + 1
      const winners = [...d.winners.map((x) => (x.order === order ? { ...x, status: 'cancelled' as const } : x)), toWinner(pick, nextOrder, order)]
      const saved = await backend.updatePrizeDraw(d.id, { winners })
      setDraws((all) => all.map((x) => (x.id === saved.id ? saved : x)))
      setRedraw({ draw: saved, order: nextOrder, nameMasked: pick.nameMasked, last4: pick.last4 })
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    }
  }

  async function removeDraw(d: PrizeDraw) {
    if (!(await confirm({ title: `${d.label} 기록을 지울까요?`, description: '당첨 기록이 지워지고, 이 차수 당첨자는 다음 추첨 대상에 다시 들어가요.', confirmText: '지우기', tone: 'danger' }))) return
    try {
      await backend.deletePrizeDraw(d.id)
      setDraws((all) => all.filter((x) => x.id !== d.id))
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    }
  }

  function poolFor(d: PrizeDraw) {
    const before = draws.filter((x) => x.id !== d.id && x.drawn_at < d.drawn_at)
    const base = eligiblePool(people, before, d.exclude_prev)
    // 등록을 지운 당첨자도 연출에는 보이게
    const ids = new Set(base.map((p) => p.id))
    const missing = d.winners.filter((w) => !ids.has(w.entry_id)).map((w) => ({ id: w.entry_id, nameMasked: w.name_masked, last4: w.last4 }))
    return [...base, ...missing]
  }

  return (
    <HostShell wide bare>
      <RoomHeader
        room={r}
        now={now}
        actions={
          <>
            <Button variant="secondary" size="sm" icon={<RefreshCw className="size-4" />} onClick={() => void load()}>
              새로고침
            </Button>
            <Button variant="secondary" size="sm" icon={showPhone ? <EyeOff className="size-4" /> : <Eye className="size-4" />} onClick={() => setShowPhone((v) => !v)}>
              {showPhone ? '번호 가리기' : '번호 전체 보기'}
            </Button>
            <Button size="sm" icon={<Download className="size-4" />} onClick={() => void exportWinners()} disabled={!draws.length}>
              당첨자 엑셀
            </Button>
          </>
        }
      />
      <div className="mx-auto max-w-[1600px] space-y-6 px-4 py-6 sm:px-6">
        {!r.prize_enabled && (
          <Callout tone="warning" title="경품 추첨이 꺼져 있어요">
            [관리] 탭의 [경품 추첨]에서 ‘경품 추첨 사용’을 켜야 [경품 추첨] 탭이 보여요. 지금까지의 결과는 그대로 볼 수 있어요.
          </Callout>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="등록 참석자" value={entries.length} tone="ping" sub={r.registration === 'open' ? '등록 받는 중' : r.registration === 'closed' ? '등록 마감' : '참석자 등록이 꺼져 있어요'} />
          <Stat label="추첨 차수" value={draws.length} tone="pong" sub={draws.length ? `마지막 ${draws[draws.length - 1].label}` : '아직 없음'} />
          <Stat label="당첨자" value={totalWon} tone="reply" sub={`남은 추첨 대상 ${drawPeople.filter((p) => !wonIds.has(p.id)).length}명${excludedCount ? ` · 제외 ${excludedCount}명` : ''}`} />
        </div>

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'entries', label: `1. 추첨 대상 · 참석자 ${entries.length}${excludedCount ? ` (제외 ${excludedCount})` : ''}`, icon: <Users /> },
            { value: 'draw', label: '2. 추첨하기', icon: <Gift /> },
            { value: 'results', label: `3. 결과 ${draws.length}`, icon: <Trophy /> },
          ]}
        />

        {tab === 'entries' && <EntriesTab room={r} entries={entries} wonIds={wonIds} showPhone={showPhone} excluded={excluded} onExcluded={setExcluded} />}
        {tab === 'draw' && (
          <DrawTab
            room={r}
            people={drawPeople}
            excludedCount={excludedCount}
            draws={draws}
            settings={settings}
            setSettings={setSettings}
            onDrawn={(d) => {
              setDraws((all) => [...all, d])
              setStage(d)
            }}
          />
        )}
        {tab === 'results' && (
          <ResultsTab
            draws={draws}
            entries={entries}
            showPhone={showPhone}
            onReplay={setStage}
            onRedraw={(d, o) => void doRedraw(d, o)}
            onDelete={(d) => void removeDraw(d)}
            onGoDraw={() => setTab('draw')}
          />
        )}
      </div>

      <Suspense fallback={null}>
        {stage && (
          <Stage
            draw={stage}
            pool={poolFor(stage)}
            speed={settings.speed}
            sound={settings.sound}
            onToggleSound={() => setSettings({ sound: !settings.sound })}
            onClose={(done) => {
              setStage(null)
              if (done) setTab('results')
            }}
          />
        )}
        {redraw && (
          <RedrawReveal
            label={redraw.draw.label}
            order={redraw.order}
            nameMasked={redraw.nameMasked}
            last4={redraw.last4}
            names={people.map((p) => p.nameMasked)}
            sound={settings.sound}
            onClose={() => setRedraw(null)}
          />
        )}
      </Suspense>
    </HostShell>
  )
}

// ---------------------------------------------------------------------------
// 1. 추첨 대상 · 등록 참석자
// ---------------------------------------------------------------------------
function EntriesTab({
  room,
  entries,
  wonIds,
  showPhone,
  excluded,
  onExcluded,
}: {
  room: Room
  entries: DrawEntry[]
  wonIds: Set<string>
  showPhone: boolean
  excluded: Set<string>
  onExcluded: (next: Set<string>) => void
}) {
  const [q, setQ] = useState('')
  const [onlyExcluded, setOnlyExcluded] = useState(false)
  const excludedCount = entries.filter((e) => excluded.has(e.id)).length
  const toggle = (entryId: string, on: boolean) => {
    const next = new Set(excluded)
    if (on) next.add(entryId)
    else next.delete(entryId)
    onExcluded(next)
  }
  const showOrg = entries.some((e) => e.org)
  const hasPhone = entries.some((e) => e.phone)

  const visible = useMemo(() => {
    const t = q.trim()
    const base = onlyExcluded ? entries.filter((e) => excluded.has(e.id)) : entries
    if (!t) return base
    return base.filter((e) => [e.org, e.dept, e.name, e.last4].some((x) => x.includes(t)))
  }, [entries, q, onlyExcluded, excluded])
  const allVisibleExcluded = visible.length > 0 && visible.every((e) => excluded.has(e.id))

  const regStatus =
    room.registration === 'open' ? (
      <Badge tone="success" size="sm">등록 받는 중</Badge>
    ) : room.registration === 'closed' ? (
      <Badge size="sm">등록 마감</Badge>
    ) : (
      <Badge tone="outline" size="sm">등록 꺼짐</Badge>
    )

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-medium">등록 참석자</h2>
          <span className="tabular text-sm text-fg-3">
            {entries.length}명{excludedCount > 0 && <> · 추첨 제외 <b className="text-danger">{excludedCount}</b>명</>}
          </span>
          {excludedCount > 0 && (
            <>
              <button onClick={() => setOnlyExcluded((v) => !v)} className={cn('h-7 rounded-md px-2 text-xs ring-1 ring-inset ring-line hover:text-fg', onlyExcluded ? 'bg-surface-3 text-fg' : 'text-fg-2')}>
                {onlyExcluded ? '전체 보기' : '제외만 보기'}
              </button>
              <button
                onClick={() => {
                  onExcluded(new Set())
                  setOnlyExcluded(false)
                }}
                className="h-7 rounded-md px-2 text-xs text-fg-3 hover:text-fg"
              >
                제외 모두 풀기
              </button>
            </>
          )}
          <label className="ml-auto flex h-8 items-center gap-2 rounded-lg px-3 ring-1 ring-inset ring-line focus-within:ring-fg/60">
            <Search className="size-3.5 stroke-[1.5] text-fg-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·소속·추첨번호" className="w-40 bg-transparent text-sm outline-none" />
          </label>
        </div>
        {visible.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={entries.length ? (onlyExcluded && !q.trim() ? '추첨 제외로 고른 참석자가 없어요' : '조건에 맞는 참석자가 없어요') : '아직 등록한 참석자가 없어요'}
            description={entries.length ? undefined : '진행 화면에서 [참석자 등록]을 누르면 교육생 화면에 등록 창이 떠요. 등록한 사람이 바로 여기 추첨 대상으로 들어와요.'}
          />
        ) : (
          <div className="max-h-[70dvh] overflow-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface text-xs text-fg-3">
                <tr>
                  <th className="w-[84px] py-3 pl-5 pr-2">
                    <Checkbox
                      checked={allVisibleExcluded}
                      onChange={(on) => {
                        const next = new Set(excluded)
                        visible.forEach((e) => (on ? next.add(e.id) : next.delete(e.id)))
                        onExcluded(next)
                      }}
                      tone="ping"
                    >
                      <span className="text-xs text-fg-3">제외</span>
                    </Checkbox>
                  </th>
                  <th className="px-3 py-3">번호</th>
                  {showOrg && <th className="px-3 py-3">소속 기관</th>}
                  <th className="px-3 py-3">부서</th>
                  <th className="px-3 py-3">성명</th>
                  {hasPhone && <th className="px-3 py-3">휴대폰</th>}
                  <th className="px-3 py-3">추첨번호</th>
                  <th className="px-3 py-3 text-right">등록</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((e) => (
                  <tr key={e.id} className={cn('transition hover:bg-surface-2', excluded.has(e.id) && 'bg-surface-2/60 text-fg-3 [&_td]:text-fg-3')}>
                    <td className="py-3 pl-5 pr-2">
                      <Checkbox checked={excluded.has(e.id)} onChange={(on) => toggle(e.id, on)} tone="ping">
                        <span className="sr-only">{e.name} 추첨 제외</span>
                      </Checkbox>
                    </td>
                    <td className="tabular px-3 py-3 text-fg-3">{entries.indexOf(e) + 1}</td>
                    {showOrg && <td className="px-3 py-3">{e.org || <span className="text-fg-3">—</span>}</td>}
                    <td className="px-3 py-3">{e.dept}</td>
                    <td className="px-3 py-3 text-fg">
                      {e.name} {wonIds.has(e.id) && <Badge tone="ping" size="sm" className="ml-1">당첨</Badge>}
                      {excluded.has(e.id) && <Badge tone="outline" size="sm" className="ml-1">추첨 제외</Badge>}
                    </td>
                    {hasPhone && <td className="tabular px-3 py-3 text-fg-2">{phoneText(e.phone, showPhone)}</td>}
                    <td className="px-3 py-3 font-mono text-fg">{e.last4}</td>
                    <td className="tabular px-3 py-3 text-right text-xs text-fg-3">{formatClock(e.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <aside className="space-y-4">
        <section className="rounded-2xl bg-surface p-5 ring-1 ring-line">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14px] font-medium">
              <UserCheck className="size-4 stroke-[1.5] text-fg-3" /> 추첨 대상
            </h3>
            {regStatus}
          </div>
          <p className="text-[13px] leading-relaxed text-fg-2">
            이 강의에 <b className="text-fg">참석자 등록</b>을 한 사람이 모두 추첨 대상이에요. 따로 응모 링크나 명단 파일을 받지 않아요.
          </p>
          <ul className="mt-3 space-y-1.5 text-[13px] leading-relaxed text-fg-3">
            <li>· 진행 화면에서 [참석자 등록 받기]를 켜고 [참석자 등록]을 누르면 교육생 화면에 등록 창이 떠요.</li>
            <li>· 추첨번호는 휴대폰 번호 뒷 4자리예요. 휴대폰을 받지 않은 강의는 등록 순번이에요.</li>
            <li>· 늦게 등록한 사람도 [새로고침]하면 바로 대상에 들어가요.</li>
            <li>· 강사·운영진처럼 추첨에서 뺄 사람은 왼쪽 [제외]를 체크하세요. 이 브라우저에 강의별로 저장되고, 추첨과 재추첨 모두에서 빠져요.</li>
          </ul>
        </section>
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. 추첨하기
// ---------------------------------------------------------------------------
function DrawTab({
  room,
  people,
  excludedCount,
  draws,
  settings,
  setSettings,
  onDrawn,
}: {
  room: Room
  people: ReturnType<typeof toPerson>[]
  excludedCount: number
  draws: PrizeDraw[]
  settings: Settings
  setSettings: (p: Partial<Settings>) => void
  onDrawn: (d: PrizeDraw) => void
}) {
  const toast = useToast()
  const nextNo = draws.reduce((m, d) => Math.max(m, d.round_no), 0) + 1
  const [roundNo, setRoundNo] = useState(nextNo)
  const [label, setLabel] = useState('')
  const [prize, setPrize] = useState('')
  const [countText, setCountText] = useState('3')
  const [exclude, setExclude] = useState(true)
  const [method, setMethod] = useState<DrawMethod | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => setRoundNo(nextNo), [nextNo])

  const pool = useMemo(() => eligiblePool(people, draws, exclude), [people, draws, exclude])
  const count = Number(countText)
  const countValid = Number.isInteger(count) && count >= 1 && count <= pool.length
  const recommended = recommendMethod(countValid ? count : 1)
  const lottoLocked = countValid && count > LOTTO_MAX
  const chosen = method && !(method === 'lotto' && lottoLocked) ? method : recommended
  const autoLabel = `${roundNo}차`
  const dupRound = draws.some((d) => d.round_no === roundNo)
  const isAuto = settings.progress === 'auto'

  if (!people.length)
    return (
      <section className="rounded-2xl bg-surface ring-1 ring-line">
        {excludedCount ? (
          <EmptyState icon={<Users />} title="추첨할 참석자가 없어요" description={`등록 참석자 ${excludedCount}명이 모두 추첨 제외로 골라져 있어요. [1. 추첨 대상]에서 제외를 풀어 주세요.`} />
        ) : (
          <EmptyState icon={<Users />} title="아직 등록한 참석자가 없어요" description="진행 화면에서 [참석자 등록]을 누르면 교육생이 등록하고, 등록한 사람이 바로 추첨 대상이 돼요." />
        )}
      </section>
    )

  async function start() {
    if (!Number.isInteger(roundNo) || roundNo < 1) return toast.show('차수는 1 이상의 숫자로 입력해 주세요.', 'danger')
    if (dupRound) return toast.show(`${roundNo}차는 이미 추첨했어요. 다른 차수 번호를 넣거나 결과에서 해당 차수를 지워 주세요.`, 'danger')
    if (!countValid) return toast.show(pool.length ? `당첨 인원은 1~${pool.length}명 사이로 입력해 주세요.` : '추첨할 수 있는 참석자가 남아 있지 않아요.', 'danger')
    setBusy(true)
    try {
      // 버튼을 누르는 순간 당첨자를 crypto 난수로 확정하고 저장한 뒤 연출한다
      const winners = pickWinners(pool, count).map((p, i) => toWinner(p, i + 1))
      const d = await backend.createPrizeDraw({
        room_id: room.id,
        round_no: roundNo,
        label: label.trim() || autoLabel,
        prize: prize.trim(),
        winner_count: count,
        method: chosen,
        progress: settings.progress,
        exclude_prev: exclude,
        pool_size: pool.length,
        winners,
      })
      setLabel('')
      setPrize('')
      setMethod(null)
      onDrawn(d)
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <section className="space-y-6 rounded-2xl bg-surface p-6 ring-1 ring-line">
        <div>
          <h2 className="text-[17px] font-medium">이번 차수 설정</h2>
          <p className="mt-1 text-[13px] text-fg-2">추첨 버튼을 누르는 순간 당첨자가 암호학적 난수로 확정되고, 무대 연출은 그 결과를 보여 주기만 해요.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[110px_1fr]">
          <Field label="차수" htmlFor="pz-no" error={dupRound ? '이미 있는 차수예요' : null}>
            <Input id="pz-no" type="number" min={1} value={roundNo} onChange={(e) => setRoundNo(Number(e.target.value))} />
          </Field>
          <Field label="차수 이름" htmlFor="pz-label" optional>
            <Input id="pz-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={30} placeholder={autoLabel} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
          <Field label="경품" htmlFor="pz-prize" optional>
            <Input id="pz-prize" value={prize} onChange={(e) => setPrize(e.target.value)} maxLength={40} placeholder="예: 커피 쿠폰, 무선 이어폰" />
          </Field>
          <Field label="당첨 인원" htmlFor="pz-count" error={!countValid && countText !== '' ? `1~${pool.length}명` : null}>
            <Input id="pz-count" type="number" min={1} max={pool.length} value={countText} onChange={(e) => setCountText(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 px-4 py-3 ring-1 ring-inset ring-line">
          <Checkbox checked={exclude} onChange={setExclude}>
            <span className="text-[14px]">이전 차수 당첨자(불참 취소 포함) 제외</span>
          </Checkbox>
          <span className="tabular text-[13px] text-fg-2">
            추첨 대상 <b className="text-fg">{pool.length}</b>명{exclude && people.length > pool.length && <> · 이전 당첨 {people.length - pool.length}명 제외</>}{excludedCount > 0 && <> · 직접 제외 {excludedCount}명</>}
          </span>
        </div>

        <div>
          <p className="mb-2 text-[13px] font-medium text-fg-2">추첨 방식</p>
          <div role="radiogroup" className="grid gap-2.5 sm:grid-cols-3">
            {METHODS.map((m) => {
              const locked = m.id === 'lotto' && lottoLocked
              const active = chosen === m.id
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={locked}
                  onClick={() => setMethod(m.id)}
                  className={cn(
                    'relative flex flex-col items-start rounded-xl p-4 text-left ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-45',
                    active ? 'bg-surface ring-2 ring-ping-500' : 'bg-surface ring-line-strong hover:ring-fg-3/60',
                  )}
                >
                  <span className="flex w-full items-center gap-2">
                    <b className="text-[15px] font-medium">{m.name}</b>
                    {recommended === m.id && <Badge tone="ping" size="sm" className="ml-auto">추천</Badge>}
                    {locked && <Badge size="sm" className="ml-auto">{LOTTO_MAX}명까지</Badge>}
                  </span>
                  <span className="mt-0.5 text-xs text-fg-3">{m.fit}</span>
                  <span className="mt-2 text-[12.5px] leading-relaxed text-fg-2">{m.desc}</span>
                </button>
              )
            })}
          </div>
        </div>
      </section>

      <aside className="space-y-4 xl:sticky xl:top-6">
        <section className="space-y-5 rounded-2xl bg-surface p-5 ring-1 ring-line">
          <div>
            <p className="mb-2 text-[13px] font-medium text-fg-2">진행 방식</p>
            <div className="grid gap-2">
              {(
                [
                  { v: 'manual', icon: <Hand />, t: '수동 추첨', d: 'Space·클릭으로 한 명(한 단계)씩 공개' },
                  { v: 'auto', icon: <Zap />, t: '일괄 추첨', d: '누르지 않아도 차례로 자동 공개 · Space로 일시정지' },
                ] as const
              ).map((o) => (
                <button
                  key={o.v}
                  type="button"
                  onClick={() => setSettings({ progress: o.v })}
                  className={cn(
                    'flex items-start gap-3 rounded-xl p-3 text-left ring-1 ring-inset transition [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.6]',
                    settings.progress === o.v ? 'ring-2 ring-ping-500' : 'ring-line-strong hover:ring-fg-3/60',
                  )}
                >
                  {o.icon}
                  <span>
                    <b className="block text-[14px] font-medium">{o.t}</b>
                    <span className="text-[12.5px] text-fg-2">{o.d}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] font-medium text-fg-2">연출 속도</span>
            <Segmented
              size="sm"
              value={settings.speed}
              onChange={(v) => setSettings({ speed: v })}
              options={[
                { value: 'normal', label: '보통(긴장감)' },
                { value: 'fast', label: '빠르게' },
              ]}
            />
          </div>
          <Switch size="sm" checked={settings.sound} onChange={(v) => setSettings({ sound: v })} label="효과음" />
          <Button block size="xl" variant="brand" loading={busy} disabled={!countValid || dupRound} icon={isAuto ? <Zap className="size-5" /> : <Play className="size-5" />} onClick={() => void start()}>
            {label.trim() || autoLabel} {countValid ? `${count}명 ` : ''}
            {isAuto ? '일괄 추첨' : '추첨 시작'}
          </Button>
          <p className="text-xs leading-relaxed text-fg-3">무대 단축키: Space 다음(일괄은 일시정지) · A 전체 공개 · F 전체 화면 · M 소리 · Esc 닫기</p>
        </section>
      </aside>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3. 결과
// ---------------------------------------------------------------------------
function ResultsTab({
  draws,
  entries,
  showPhone,
  onReplay,
  onRedraw,
  onDelete,
  onGoDraw,
}: {
  draws: PrizeDraw[]
  entries: DrawEntry[]
  showPhone: boolean
  onReplay: (d: PrizeDraw) => void
  onRedraw: (d: PrizeDraw, order: number) => void
  onDelete: (d: PrizeDraw) => void
  onGoDraw: () => void
}) {
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries])
  const [q, setQ] = useState('')
  const t = q.trim()
  if (!draws.length)
    return (
      <section className="rounded-2xl bg-surface ring-1 ring-line">
        <EmptyState icon={<Trophy />} title="아직 추첨한 차수가 없어요" description="[2. 추첨하기]에서 차수·인원·방식을 정하고 추첨을 시작하면 여기에 결과가 쌓여요." action={<Button size="sm" onClick={onGoDraw}>추첨하러 가기</Button>} />
      </section>
    )
  const sorted = [...draws].sort((a, b) => b.round_no - a.round_no)
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Callout tone="neutral" className="min-w-0 flex-1">
          불참한 당첨자는 [불참 · 재추첨]을 누르면 취소로 기록하고 1명을 새로 뽑아요. 엑셀에는 취소·재추첨 기록도 함께 남아요.
        </Callout>
        <label className="flex h-9 items-center gap-2 rounded-lg bg-surface px-3 ring-1 ring-inset ring-line focus-within:ring-fg/60">
          <Search className="size-3.5 stroke-[1.5] text-fg-3" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·추첨번호로 찾기" className="w-40 bg-transparent text-sm outline-none" />
        </label>
      </div>
      {sorted.map((d) => {
        const list = [...d.winners].sort((a, b) => a.order - b.order).filter((w) => {
          if (!t) return true
          const e = byId.get(w.entry_id)
          return w.last4.includes(t) || w.name_masked.includes(t) || !!e?.name.includes(t)
        })
        const won = d.winners.filter((w) => w.status === 'won').length
        return (
          <section key={d.id} className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
            <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
              <Badge tone="ping">{d.label}</Badge>
              <h3 className="min-w-0 flex-1 truncate text-[15px] font-medium">
                {d.prize || '경품'} <span className="tabular ml-1 text-[13px] font-normal text-fg-3">· 당첨 {won}명 · 대상 {d.pool_size}명 · {METHODS.find((m) => m.id === d.method)?.name} · {formatClock(d.drawn_at)}</span>
              </h3>
              <Button size="sm" variant="secondary" icon={<Play className="size-4" />} onClick={() => onReplay(d)}>
                무대 다시 보기
              </Button>
              <Button size="sm" variant="ghost" className="text-fg-3 hover:text-danger" icon={<Trash2 className="size-4" />} onClick={() => onDelete(d)}>
                지우기
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line text-xs text-fg-3">
                  <tr>
                    <th className="w-16 px-5 py-2.5">순번</th>
                    <th className="px-3 py-2.5">성명</th>
                    <th className="px-3 py-2.5">소속</th>
                    <th className="px-3 py-2.5">휴대폰</th>
                    <th className="px-3 py-2.5">추첨번호</th>
                    <th className="px-3 py-2.5">상태</th>
                    <th className="px-5 py-2.5 text-right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.map((w) => {
                    const e = byId.get(w.entry_id)
                    const cancelled = w.status === 'cancelled'
                    return (
                      <tr key={`${w.entry_id}-${w.order}`} className={cn('transition hover:bg-surface-2', cancelled && 'text-fg-3')}>
                        <td className="tabular px-5 py-2.5">{w.order}</td>
                        <td className={cn('px-3 py-2.5', !cancelled && 'text-fg', cancelled && 'line-through')}>{e?.name ?? w.name_masked}</td>
                        <td className="px-3 py-2.5 text-fg-2">{e ? [e.org, e.dept].filter(Boolean).join(' · ') : <span className="text-fg-3">등록 삭제됨</span>}</td>
                        <td className="tabular px-3 py-2.5 text-fg-2">{e ? phoneText(e.phone, showPhone) : '—'}</td>
                        <td className="px-3 py-2.5 font-mono">{w.last4}</td>
                        <td className="px-3 py-2.5">
                          {cancelled ? <Badge size="sm">불참·취소</Badge> : w.replacement_for ? <Badge tone="pong" size="sm">재추첨 ({w.replacement_for}번 대신)</Badge> : <Badge tone="reply" size="sm">당첨</Badge>}
                        </td>
                        <td className="px-5 py-2.5 text-right">
                          {!cancelled && (
                            <button onClick={() => onRedraw(d, w.order)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-fg-2 hover:bg-surface-3 hover:text-fg">
                              <RotateCcw className="size-3.5 stroke-[1.5]" /> 불참 · 재추첨
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
    </div>
  )
}
