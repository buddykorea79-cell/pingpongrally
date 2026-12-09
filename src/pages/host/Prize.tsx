import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router'
import { QRCodeSVG } from 'qrcode.react'
import { Check, Copy, Download, Eye, EyeOff, Gift, Hand, Play, QrCode, RefreshCw, RotateCcw, Search, Trash2, Trophy, Users, Zap } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { DrawMethod, DrawProgress, PrizeDraw, PrizeEntry, Room } from '@/lib/types'
import { useDocumentTitle, useNow } from '@/lib/hooks'
import { errorMessage } from '@/lib/errors'
import { eligiblePool, LOTTO_MAX, METHODS, pickWinners, recommendMethod, toPerson, toWinner } from '@/lib/prize'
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
const loadSettings = (): Settings => {
  try {
    return { sound: true, speed: 'normal', progress: 'manual', ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as Partial<Settings>) }
  } catch {
    return { sound: true, speed: 'normal', progress: 'manual' }
  }
}

export function prizeUrl(token: string) {
  return `${location.origin}/p/${token}`
}

const maskDigits = (d: string) => formatPhoneDigits(d).replace(/-(\d{3,4})-/, (_, m: string) => `-${'*'.repeat(m.length)}-`)

export default function Prize() {
  const { id } = useParams()
  const toast = useToast()
  const confirm = useConfirm()
  const now = useNow(60_000)
  const [room, setRoom] = useState<Room | null | undefined>(undefined)
  const [entries, setEntries] = useState<PrizeEntry[]>([])
  const [draws, setDraws] = useState<PrizeDraw[]>([])
  const [tab, setTab] = useState<Tab>('entries')
  const [settings, setSettingsState] = useState<Settings>(loadSettings)
  const [stage, setStage] = useState<PrizeDraw | null>(null)
  const [redraw, setRedraw] = useState<{ draw: PrizeDraw; order: number; nameMasked: string; last4: string } | null>(null)
  const [showPhone, setShowPhone] = useState(false)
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
      const [e, d] = await Promise.all([backend.listPrizeEntries(id), backend.listPrizeDraws(id)])
      setEntries(e)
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

  if (room === undefined) return <HostShell wide bare><BallLoader className="min-h-[60dvh]" /></HostShell>
  if (!room) return <HostShell><EmptyState title="강의를 찾을 수 없어요" /></HostShell>
  const r = room

  async function exportEntries() {
    const ok = await confirm({
      title: '개인정보가 담긴 파일을 내려받아요',
      description: '응모자 명단에는 성명·소속·휴대폰 번호가 들어 있어요.',
      body: (
        <ul className="space-y-1.5 rounded-2xl bg-warning-soft p-4 text-[13px] leading-relaxed text-fg-2 ring-1 ring-inset ring-warning/30">
          <li>· 경품 추첨·전달 목적 외에는 쓰지 말고, 끝나면 지워 주세요.</li>
          <li>· 메일·메신저로 보낼 때는 암호를 걸고, 공용 폴더에 두지 마세요.</li>
          <li>· 휴대폰 번호는 {showPhone ? <b>전체가 표시돼요</b> : '가운데가 가려진 채로 저장돼요'}.</li>
        </ul>
      ),
      confirmText: '확인하고 내려받기',
    })
    if (!ok) return
    const { downloadPrizeEntries } = await import('@/lib/export/excel')
    await downloadPrizeEntries(r, entries, { collectOrg: r.prize_collect_org || entries.some((e) => e.org), fullPhone: showPhone, wonIds })
  }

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
      description: `${w.name_masked}(${w.last4}) 님은 ‘불참·취소’로 기록되고, 이 차수 당첨자${d.exclude_prev ? '와 다른 차수 당첨자' : ''}를 뺀 응모자 중에서 1명을 새로 뽑아요.`,
      confirmText: '취소하고 재추첨',
    })
    if (!ok) return
    try {
      const pool = eligiblePool(people, draws, d.exclude_prev, d.id)
      if (!pool.length) throw new Error('다시 뽑을 수 있는 응모자가 없어요.')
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
    // 응모를 취소한 당첨자도 연출에는 보이게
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
            <Button variant="secondary" size="sm" icon={<Download className="size-4" />} onClick={() => void exportEntries()} disabled={!entries.length}>
              응모자 엑셀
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
            [관리] 탭의 [경품 추첨]에서 ‘경품 추첨 사용’을 켜야 응모를 받을 수 있어요. 지금까지의 명단과 결과는 그대로 볼 수 있어요.
          </Callout>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="응모자" value={entries.length} tone="ping" sub={r.prize_entry === 'open' ? '응모 받는 중' : r.prize_entry === 'closed' ? '응모 마감' : '아직 응모를 받지 않아요'} />
          <Stat label="추첨 차수" value={draws.length} tone="pong" sub={draws.length ? `마지막 ${draws[draws.length - 1].label}` : '아직 없음'} />
          <Stat label="당첨자" value={totalWon} tone="reply" sub={`남은 추첨 대상 ${Math.max(0, entries.length - totalWon)}명`} />
        </div>

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'entries', label: `1. 응모 받기 · 명단 ${entries.length}`, icon: <Users /> },
            { value: 'draw', label: '2. 추첨하기', icon: <Gift /> },
            { value: 'results', label: `3. 결과 ${draws.length}`, icon: <Trophy /> },
          ]}
        />

        {tab === 'entries' && <EntriesTab room={r} entries={entries} wonIds={wonIds} showPhone={showPhone} onRoom={setRoom} onReload={load} />}
        {tab === 'draw' && (
          <DrawTab
            room={r}
            people={people}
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
// 1. 응모 받기 · 명단
// ---------------------------------------------------------------------------
function EntriesTab({
  room,
  entries,
  wonIds,
  showPhone,
  onRoom,
  onReload,
}: {
  room: Room
  entries: PrizeEntry[]
  wonIds: Set<string>
  showPhone: boolean
  onRoom: (r: Room) => void
  onReload: () => Promise<void>
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const [q, setQ] = useState('')
  const [controller, setController] = useState(room.controller_name)
  const [contact, setContact] = useState(room.contact)
  const [copied, setCopied] = useState(false)
  const [bigQr, setBigQr] = useState(false)
  const [busy, setBusy] = useState(false)
  const url = prizeUrl(room.prize_token)
  const closed = room.status === 'closed'
  const showOrg = room.prize_collect_org || entries.some((e) => e.org)

  const visible = useMemo(() => {
    const t = q.trim()
    if (!t) return entries
    return entries.filter((e) => [e.org, e.dept, e.name, e.phone.slice(-4)].some((x) => x.includes(t)))
  }, [entries, q])

  async function patch(p: Parameters<typeof backend.updateRoom>[1], msg?: string) {
    setBusy(true)
    try {
      onRoom(await backend.updateRoom(room.id, p))
      if (msg) toast.show(msg)
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function removeEntry(e: PrizeEntry) {
    if (!(await confirm({ title: `${e.name} 님의 응모를 지울까요?`, description: '추첨 대상에서 빠지고 되돌릴 수 없어요. 이미 당첨된 기록은 결과에 남아요.', confirmText: '지우기', tone: 'danger' }))) return
    try {
      await backend.deletePrizeEntry(e.id)
      await onReload()
    } catch (err) {
      toast.show(errorMessage(err), 'danger')
    }
  }

  const status =
    room.prize_entry === 'open' ? (
      <Badge tone="success" size="sm">받는 중</Badge>
    ) : room.prize_entry === 'closed' ? (
      <Badge size="sm">마감</Badge>
    ) : (
      <Badge tone="outline" size="sm">준비</Badge>
    )

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="overflow-hidden rounded-2xl bg-surface ring-1 ring-line">
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-medium">응모자 명단</h2>
          <span className="tabular text-sm text-fg-3">{entries.length}명</span>
          <label className="ml-auto flex h-8 items-center gap-2 rounded-lg px-3 ring-1 ring-inset ring-line focus-within:ring-fg/60">
            <Search className="size-3.5 stroke-[1.5] text-fg-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·소속·추첨번호" className="w-40 bg-transparent text-sm outline-none" />
          </label>
        </div>
        {visible.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title={entries.length ? '조건에 맞는 응모자가 없어요' : '아직 응모자가 없어요'}
            description={entries.length ? undefined : '오른쪽에서 응모를 열고 QR이나 링크를 보여 주면 여기에 명단이 쌓여요.'}
          />
        ) : (
          <div className="max-h-[70dvh] overflow-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface text-xs text-fg-3">
                <tr>
                  <th className="px-5 py-3">번호</th>
                  {showOrg && <th className="px-3 py-3">소속 기관</th>}
                  <th className="px-3 py-3">부서</th>
                  <th className="px-3 py-3">성명</th>
                  <th className="px-3 py-3">휴대폰</th>
                  <th className="px-3 py-3">추첨번호</th>
                  <th className="px-3 py-3 text-right">응모</th>
                  <th className="w-12 px-3 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {visible.map((e) => (
                  <tr key={e.id} className="group transition hover:bg-surface-2">
                    <td className="tabular px-5 py-3 text-fg-3">{entries.indexOf(e) + 1}</td>
                    {showOrg && <td className="px-3 py-3">{e.org || <span className="text-fg-3">—</span>}</td>}
                    <td className="px-3 py-3">{e.dept}</td>
                    <td className="px-3 py-3 text-fg">
                      {e.name} {wonIds.has(e.id) && <Badge tone="ping" size="sm" className="ml-1">당첨</Badge>}
                    </td>
                    <td className="tabular px-3 py-3 text-fg-2">{showPhone ? formatPhoneDigits(e.phone) : maskDigits(e.phone)}</td>
                    <td className="px-3 py-3 font-mono text-fg">{e.phone.slice(-4)}</td>
                    <td className="tabular px-3 py-3 text-right text-xs text-fg-3">{formatClock(e.created_at)}</td>
                    <td className="px-3 py-3 text-right">
                      <button onClick={() => void removeEntry(e)} aria-label="응모 지우기" className="rounded-md p-1.5 text-fg-3 opacity-0 transition hover:bg-surface-3 hover:text-danger group-hover:opacity-100 focus:opacity-100">
                        <Trash2 className="size-4 stroke-[1.5]" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <aside className="space-y-4">
        <section className="rounded-2xl bg-surface p-5 ring-1 ring-line">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[14px] font-medium">
              <Gift className="size-4 stroke-[1.5] text-fg-3" /> 경품 응모 받기
            </h3>
            {status}
          </div>

          <Switch
            size="sm"
            checked={room.prize_collect_org}
            onChange={(v) => void patch({ prize_collect_org: v }, v ? '소속 기관도 받아요.' : '소속 기관은 받지 않아요.')}
            disabled={busy}
            label="소속 기관 받기"
            description="끄면 응모 폼에 부서·성명·휴대폰만 나와요."
          />

          {!room.prize_enabled ? (
            <p className="mt-5 border-t border-line pt-5 text-[13px] text-fg-3">[관리]에서 경품 추첨을 켜면 응모를 열 수 있어요.</p>
          ) : room.prize_entry === 'off' ? (
            <div className="mt-5 space-y-4 border-t border-line pt-5">
              <p className="text-[13px] leading-relaxed text-fg-2">응모 폼을 열면 QR·링크가 생겨요. 응모자는 {room.prize_collect_org ? '소속 기관, ' : ''}부서, 성명, 휴대폰 번호(숫자만)를 쓰고 개인정보 수집·이용에 동의해요.</p>
              <Field label="개인정보처리자" htmlFor="pz-ctl" hint="동의 문안에 들어가요. 강사명이나 주관 기관명">
                <Input id="pz-ctl" value={controller} onChange={(e) => setController(e.target.value)} maxLength={80} placeholder="예: 핑퐁교육원" />
              </Field>
              <Field label="문의처" htmlFor="pz-contact" optional>
                <Input id="pz-contact" value={contact} onChange={(e) => setContact(e.target.value)} maxLength={120} placeholder="예: 교육운영팀 02-000-0000" />
              </Field>
              {closed ? (
                <p className="text-[13px] text-fg-3">종료된 강의예요.</p>
              ) : (
                <Button
                  block
                  loading={busy}
                  disabled={!controller.trim()}
                  icon={<Gift className="size-4 stroke-[1.6]" />}
                  onClick={() => void patch({ controller_name: controller.trim(), contact: contact.trim(), prize_entry: 'open' }, '경품 응모를 받기 시작했어요.')}
                >
                  응모 열기
                </Button>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-3 border-t border-line pt-5">
              <div className="flex items-start gap-4">
                <button onClick={() => setBigQr(true)} className="shrink-0 rounded-xl bg-white p-2 ring-1 ring-line transition hover:scale-[1.02]" aria-label="QR 크게 보기">
                  <QRCodeSVG value={url} size={96} level="M" marginSize={0} />
                </button>
                <div className="min-w-0 space-y-2">
                  <p className="text-[13px] leading-relaxed text-fg-2">휴대폰 카메라로 QR을 찍거나 링크를 열면 응모 폼이 나와요.</p>
                  <Button size="sm" variant="secondary" icon={<QrCode className="size-4" />} onClick={() => setBigQr(true)}>
                    QR 크게 띄우기
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-lg bg-surface-2 py-1.5 pl-3 pr-1.5 ring-1 ring-inset ring-line">
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-fg-2">{url.replace(/^https?:\/\//, '')}</span>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(url)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  }}
                  className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-fg-2 hover:bg-surface hover:text-fg"
                >
                  {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5 stroke-[1.5]" />}
                  {copied ? '복사됨' : '복사'}
                </button>
              </div>
              {room.prize_entry === 'open' ? (
                <Button block size="sm" variant="secondary" loading={busy} onClick={() => void patch({ prize_entry: 'closed' }, '응모를 마감했어요.')}>
                  응모 마감
                </Button>
              ) : !closed ? (
                <Button block size="sm" loading={busy} onClick={() => void patch({ prize_entry: 'open' }, '응모를 다시 받아요.')}>
                  응모 다시 열기
                </Button>
              ) : null}
              <p className="text-xs leading-relaxed text-fg-3">개인정보처리자: {room.controller_name || '—'} · 응모 정보는 참석자 등록과 같은 일정(강의 종료 7일 뒤)에 자동 파기돼요.</p>
            </div>
          )}
        </section>
      </aside>

      {bigQr && (
        <div className="dark fixed inset-0 z-50 flex animate-fade-in cursor-pointer items-center justify-center bg-[#07080c]/95 text-white backdrop-blur-md" onClick={() => setBigQr(false)}>
          <div className="flex flex-col items-center gap-10 px-6 lg:flex-row lg:gap-20">
            <div className="rounded-[40px] bg-white p-8 shadow-pop">
              <QRCodeSVG value={url} size={Math.min(window.innerHeight * 0.55, 520)} level="M" marginSize={0} />
            </div>
            <div>
              <p className="flex items-center gap-3 text-2xl font-semibold text-ping-400">
                <Gift className="size-7" /> 경품 응모
              </p>
              <p className="mt-4 max-w-xl text-[56px] font-extrabold leading-[1.15] tracking-[-0.04em]">{room.title}</p>
              <p className="mt-6 text-2xl text-white/60">휴대폰 카메라로 QR을 비추고 응모해 주세요.</p>
              <p className="tabular mt-3 text-xl text-white/45">지금 {entries.length}명 응모</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. 추첨하기
// ---------------------------------------------------------------------------
function DrawTab({
  room,
  people,
  draws,
  settings,
  setSettings,
  onDrawn,
}: {
  room: Room
  people: ReturnType<typeof toPerson>[]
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
        <EmptyState icon={<Users />} title="아직 응모자가 없어요" description="[1. 응모 받기 · 명단]에서 응모를 열고 QR을 띄워 주세요." />
      </section>
    )

  async function start() {
    if (!Number.isInteger(roundNo) || roundNo < 1) return toast.show('차수는 1 이상의 숫자로 입력해 주세요.', 'danger')
    if (dupRound) return toast.show(`${roundNo}차는 이미 추첨했어요. 다른 차수 번호를 넣거나 결과에서 해당 차수를 지워 주세요.`, 'danger')
    if (!countValid) return toast.show(pool.length ? `당첨 인원은 1~${pool.length}명 사이로 입력해 주세요.` : '추첨할 수 있는 응모자가 남아 있지 않아요.', 'danger')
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
            추첨 대상 <b className="text-fg">{pool.length}</b>명{exclude && people.length > pool.length && <> · {people.length - pool.length}명 제외</>}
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
  entries: PrizeEntry[]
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
                        <td className="px-3 py-2.5 text-fg-2">{e ? [e.org, e.dept].filter(Boolean).join(' · ') : <span className="text-fg-3">응모 취소됨</span>}</td>
                        <td className="tabular px-3 py-2.5 text-fg-2">{e ? (showPhone ? formatPhoneDigits(e.phone) : maskDigits(e.phone)) : '—'}</td>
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
