import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router'
import { ChartColumn, Download, RefreshCw, Search } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { RoomStat } from '@/lib/types'
import { useDocumentTitle } from '@/lib/hooks'
import { errorMessage } from '@/lib/errors'
import { downloadBlob, formatShortDate, todayStamp } from '@/lib/utils'
import { HostShell, PageHeader } from '@/components/layout/HostShell'
import { Button } from '@/components/ui/Button'
import { Badge, Stat } from '@/components/ui/Display'
import { BallLoader, EmptyState, useToast } from '@/components/ui/Feedback'
import { Segmented } from '@/components/ui/Controls'

type Period = 'all' | '90' | '30' | '7'
const PERIODS: { value: Period; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: '90', label: '90일' },
  { value: '30', label: '30일' },
  { value: '7', label: '7일' },
]
const DAY = 24 * 60 * 60 * 1000

function hostKey(r: RoomStat) {
  return r.host_id ?? r.host_email ?? '알 수 없음'
}
function hostLabel(r: Pick<RoomStat, 'host_name' | 'host_email'>) {
  return r.host_name || r.host_email || '알 수 없음'
}
function fullDate(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}
function statusOf(r: RoomStat): { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' | 'outline' } {
  if (r.removed_reason === 'purged') return { label: '종료·파기됨', tone: 'outline' }
  if (r.removed_reason === 'deleted') return { label: '삭제됨', tone: 'danger' }
  if (r.status === 'live') return { label: '진행 중', tone: 'success' }
  if (r.status === 'closed') return { label: '종료', tone: 'neutral' }
  return { label: '준비', tone: 'warning' }
}

/** 관리자 전용: 누가 강의를 열었고 얼마나 참여했는지. 강의실이 파기·삭제돼도 기록은 남는다. */
export default function AdminStats() {
  useDocumentTitle('관리자 통계')
  const toast = useToast()
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [rows, setRows] = useState<RoomStat[] | null>(null)
  const [period, setPeriod] = useState<Period>('all')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      setRows(await backend.listRoomStats())
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void backend.isStatsAdmin().then((ok) => {
      setAllowed(ok)
      if (ok) void load()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    if (!rows) return []
    const since = period === 'all' ? 0 : Date.now() - Number(period) * DAY
    const needle = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (new Date(r.created_at).getTime() < since) return false
      if (!needle) return true
      return [r.title, r.host_name, r.host_email].some((v) => v?.toLowerCase().includes(needle))
    })
  }, [rows, period, q])

  const totals = useMemo(() => {
    const started = filtered.filter((r) => r.started_at)
    return {
      rooms: filtered.length,
      started: started.length,
      hosts: new Set(filtered.map(hostKey)).size,
      members: filtered.reduce((s, r) => s + r.members, 0),
      avg: started.length ? Math.round(started.reduce((s, r) => s + r.members, 0) / started.length) : 0,
      pongs: filtered.reduce((s, r) => s + r.pongs, 0),
      surveys: filtered.reduce((s, r) => s + r.survey_responses, 0),
    }
  }, [filtered])

  const byHost = useMemo(() => {
    const map = new Map<string, { key: string; name: string; email: string | null; rooms: number; started: number; members: number; pongs: number; surveys: number; last: string }>()
    for (const r of filtered) {
      const k = hostKey(r)
      const h = map.get(k) ?? { key: k, name: hostLabel(r), email: r.host_email, rooms: 0, started: 0, members: 0, pongs: 0, surveys: 0, last: r.created_at }
      h.rooms++
      if (r.started_at) h.started++
      h.members += r.members
      h.pongs += r.pongs
      h.surveys += r.survey_responses
      if (r.created_at > h.last) h.last = r.created_at
      map.set(k, h)
    }
    return [...map.values()].sort((a, b) => b.rooms - a.rooms || b.members - a.members)
  }, [filtered])

  const exportCsv = () => {
    const head = ['개설 시각', '시작 시각', '종료 시각', '강사 이름', '강사 이메일', '강의 제목', '상태', '입장', '등록', '핑', '퐁', '퀵폴 투표', '설문 응답', '경품 응모']
    const esc = (v: unknown) => {
      const s = String(v ?? '')
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const body = filtered.map((r) =>
      [fullDate(r.created_at), fullDate(r.started_at), fullDate(r.closed_at), r.host_name, r.host_email, r.title, statusOf(r).label, r.members, r.registrations, r.pings, r.pongs, r.poll_votes, r.survey_responses, r.prize_entries]
        .map(esc)
        .join(','),
    )
    downloadBlob(new Blob(['﻿' + [head.join(','), ...body].join('\n')], { type: 'text/csv;charset=utf-8' }), `강의통계_${todayStamp()}.csv`)
  }

  if (allowed === null) return <BallLoader className="min-h-dvh" />
  if (!allowed) return <Navigate to="/host" replace />

  return (
    <HostShell wide>
      <PageHeader
        title="관리자 통계"
        description="누가 강의를 열었고 얼마나 참여했는지 모아 봐요. 강의가 7일 뒤 파기되거나 삭제돼도 숫자 기록은 남아요(참석자 개인정보는 남기지 않아요)."
        actions={
          <>
            <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" />} onClick={() => void load()} disabled={loading}>
              새로고침
            </Button>
            <Button variant="secondary" size="sm" icon={<Download className="size-4" />} onClick={exportCsv} disabled={!filtered.length}>
              CSV 내려받기
            </Button>
          </>
        }
      />

      {rows === null ? (
        <BallLoader className="py-24" />
      ) : (
        <div className="space-y-10">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented value={period} onChange={setPeriod} options={PERIODS} size="sm" />
            <label className="ml-auto flex h-8 items-center gap-2 rounded-lg px-3 ring-1 ring-inset ring-line focus-within:ring-fg/60">
              <Search className="size-3.5 stroke-[1.5] text-fg-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="강사·강의 제목 검색" className="w-44 bg-transparent text-sm outline-none" />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Stat label="개설된 강의" value={totals.rooms} sub={`시작한 강의 ${totals.started}개`} />
            <Stat label="강사" value={totals.hosts} sub="강의를 연 계정 수" tone="ping" />
            <Stat label="입장한 교육생" value={totals.members.toLocaleString()} sub={`시작한 강의당 평균 ${totals.avg}명`} tone="reply" />
            <Stat label="퐁·리플" value={totals.pongs.toLocaleString()} sub="교육생이 남긴 글" tone="pong" />
            <Stat label="설문 응답" value={totals.surveys.toLocaleString()} tone="poll" />
          </div>

          {filtered.length === 0 ? (
            <EmptyState icon={<ChartColumn />} title={rows.length ? '조건에 맞는 강의가 없어요' : '아직 기록된 강의가 없어요'} />
          ) : (
            <>
              <section>
                <p className="eyebrow mb-3">강사별</p>
                <div className="overflow-x-auto rounded-2xl bg-surface ring-1 ring-line">
                  <table className="w-full min-w-[720px] text-left text-sm">
                    <thead className="border-b border-line text-xs text-fg-3">
                      <tr>
                        <th className="px-5 py-3">강사</th>
                        <th className="px-3 py-3 text-right">개설</th>
                        <th className="px-3 py-3 text-right">시작</th>
                        <th className="px-3 py-3 text-right">입장 합계</th>
                        <th className="px-3 py-3 text-right">강의당 입장</th>
                        <th className="px-3 py-3 text-right">퐁·리플</th>
                        <th className="px-3 py-3 text-right">설문 응답</th>
                        <th className="px-5 py-3 text-right">마지막 개설</th>
                      </tr>
                    </thead>
                    <tbody className="tabular divide-y divide-line">
                      {byHost.map((h) => (
                        <tr key={h.key} className="transition hover:bg-surface-2">
                          <td className="px-5 py-3">
                            <p className="text-fg">{h.name}</p>
                            {h.email && h.email !== h.name && <p className="text-xs text-fg-3">{h.email}</p>}
                          </td>
                          <td className="px-3 py-3 text-right">{h.rooms}</td>
                          <td className="px-3 py-3 text-right">{h.started}</td>
                          <td className="px-3 py-3 text-right text-fg">{h.members.toLocaleString()}</td>
                          <td className="px-3 py-3 text-right">{h.started ? Math.round(h.members / h.started) : '—'}</td>
                          <td className="px-3 py-3 text-right">{h.pongs.toLocaleString()}</td>
                          <td className="px-3 py-3 text-right">{h.surveys.toLocaleString()}</td>
                          <td className="px-5 py-3 text-right text-xs text-fg-3">{formatShortDate(h.last)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section>
                <p className="eyebrow mb-3">강의별 · {filtered.length}개</p>
                <div className="overflow-x-auto rounded-2xl bg-surface ring-1 ring-line">
                  <table className="w-full min-w-[1000px] text-left text-sm">
                    <thead className="border-b border-line text-xs text-fg-3">
                      <tr>
                        <th className="px-5 py-3">개설</th>
                        <th className="px-3 py-3">강사</th>
                        <th className="px-3 py-3">강의 제목</th>
                        <th className="px-3 py-3">상태</th>
                        <th className="px-3 py-3 text-right">입장</th>
                        <th className="px-3 py-3 text-right">등록</th>
                        <th className="px-3 py-3 text-right">핑</th>
                        <th className="px-3 py-3 text-right">퐁·리플</th>
                        <th className="px-3 py-3 text-right">투표</th>
                        <th className="px-3 py-3 text-right">설문</th>
                        <th className="px-5 py-3 text-right">응모</th>
                      </tr>
                    </thead>
                    <tbody className="tabular divide-y divide-line">
                      {filtered.map((r) => {
                        const st = statusOf(r)
                        return (
                          <tr key={r.room_id} className="transition hover:bg-surface-2">
                            <td className="whitespace-nowrap px-5 py-3 text-xs text-fg-3" title={fullDate(r.created_at)}>
                              {fullDate(r.created_at)}
                            </td>
                            <td className="px-3 py-3">
                              <p className="max-w-[180px] truncate" title={r.host_email ?? undefined}>
                                {hostLabel(r)}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-fg">
                              <p className="max-w-[280px] truncate" title={r.title}>
                                {r.title}
                              </p>
                            </td>
                            <td className="px-3 py-3">
                              <Badge size="sm" tone={st.tone}>
                                {st.label}
                              </Badge>
                            </td>
                            <td className="px-3 py-3 text-right text-fg">{r.members}</td>
                            <td className="px-3 py-3 text-right">{r.registrations}</td>
                            <td className="px-3 py-3 text-right">{r.pings}</td>
                            <td className="px-3 py-3 text-right">{r.pongs}</td>
                            <td className="px-3 py-3 text-right">{r.poll_votes}</td>
                            <td className="px-3 py-3 text-right">{r.survey_responses}</td>
                            <td className="px-5 py-3 text-right">{r.prize_entries}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </HostShell>
  )
}
