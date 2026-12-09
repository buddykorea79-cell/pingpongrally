import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowRight, Expand, Hand, Pause, Play, Shrink, Volume2, VolumeX, X, Zap } from 'lucide-react'
import type { PrizeDraw } from '@/lib/types'
import { METHODS, toDrawWinner, type DrawPerson } from '@/lib/prize'
import { cn } from '@/lib/utils'
import { LogoMark } from '@/components/ui/Display'
import { Lotto } from './Lotto'
import { Cards } from './Cards'
import { Survival } from './Survival'
import { celebrate, type Speed } from './common'
import * as sfx from './sound'
import './prize.css'

/**
 * 추첨 무대: 발표 화면과 같은 어두운 전체 화면. 당첨자는 이미 확정되어 있고 연출만 한다.
 * 단축키: Space/→ 다음(일괄은 일시정지·계속) · A 전체 공개 · F 전체 화면 · M 소리 · Esc 닫기
 */
export function Stage({
  draw,
  pool,
  speed,
  sound,
  onToggleSound,
  onClose,
}: {
  draw: PrizeDraw
  pool: DrawPerson[]
  speed: Speed
  sound: boolean
  onToggleSound: () => void
  onClose: (done: boolean) => void
}) {
  const isAuto = draw.progress === 'auto'
  const [advance, setAdvance] = useState(0)
  const [revealAll, setRevealAll] = useState(0)
  const [paused, setPaused] = useState(false)
  const [done, setDone] = useState(false)
  const [hint, setHint] = useState('')
  const [full, setFull] = useState(!!document.fullscreenElement)
  const ref = useRef<HTMLDivElement>(null)
  const winners = useMemo(() => draw.winners.filter((w) => w.status === 'won').map(toDrawWinner), [draw])
  const method = METHODS.find((m) => m.id === draw.method)!

  useEffect(() => sfx.setSoundEnabled(sound), [sound])
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    ref.current?.focus()
    const on = () => setFull(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => {
      document.body.style.overflow = ''
      document.removeEventListener('fullscreenchange', on)
      sfx.stopAll()
    }
  }, [])

  function primary() {
    if (done) return
    if (isAuto) setPaused((p) => !p)
    else setAdvance((a) => a + 1)
  }

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.repeat) {
      if (e.code === 'Space') e.preventDefault()
      return
    }
    const k = e.key.toLowerCase()
    if (e.code === 'Space' || k === 'enter' || k === 'arrowright' || k === 'pagedown') {
      e.preventDefault()
      primary()
    } else if (k === 'a') setRevealAll((a) => a + 1)
    else if (k === 'f') void toggleFull()
    else if (k === 'm') onToggleSound()
    else if (k === 'escape' && !document.fullscreenElement) onClose(done)
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])

  const common = {
    pool,
    winners,
    prize: draw.prize,
    speed,
    advance,
    revealAll,
    auto: isAuto && !paused,
    onProgress: (_: number, h: string) => setHint(h),
    onDone: () => setDone(true),
  }

  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${draw.label} 추첨`} className="pz-stage dark fixed inset-0 z-[100] flex flex-col overflow-clip bg-[#07080c] text-white outline-none animate-fade-in">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-ping-500/50" />
      <header className="relative z-10 flex h-[88px] shrink-0 items-center gap-4 px-6 sm:px-10">
        <LogoMark className="size-10 shrink-0" mono />
        <span className="flex h-10 shrink-0 items-center rounded-full bg-ping-500 px-4 text-[17px] font-bold">{draw.label}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-xl font-semibold">{draw.prize || '경품 추첨'}</p>
          <p className="tabular truncate text-[13px] text-white/50">
            {method.name} · {draw.winner_count.toLocaleString()}명 추첨 · 대상 {draw.pool_size.toLocaleString()}명
          </p>
        </div>
        <span className="hidden h-10 items-center gap-2 rounded-full bg-white/[0.06] px-4 text-[15px] font-semibold text-white/80 ring-1 ring-white/10 md:flex [&_svg]:size-4">
          {isAuto ? <Zap /> : <Hand />}
          {isAuto ? (paused ? '일괄 추첨 · 일시정지' : '일괄 추첨') : '수동 추첨'}
        </span>
      </header>

      <main className="relative z-10 flex min-h-0 flex-1 px-6 sm:px-10 [&>*]:min-w-0 [&>*]:flex-1">
        {draw.method === 'lotto' && <Lotto {...common} />}
        {draw.method === 'cards' && <Cards {...common} />}
        {draw.method === 'survival' && <Survival {...common} />}
      </main>

      <footer className="relative z-10 flex shrink-0 items-center justify-between gap-4 px-6 pb-6 pt-4 sm:px-10">
        <p className="min-w-0 truncate text-[15px] font-semibold text-white/60" aria-live="polite">
          {paused && !done ? '일시정지됨 · Space를 누르면 이어서 진행해요' : hint}
        </p>
        <div className="flex items-center gap-1 rounded-2xl bg-white/[0.08] p-1.5 ring-1 ring-white/12 backdrop-blur">
          {!done && (
            <ToolButton onClick={() => setRevealAll((a) => a + 1)} label="남은 결과 한 번에 공개 (A)">
              전체 공개
            </ToolButton>
          )}
          <ToolButton onClick={onToggleSound} label={sound ? '소리 끄기 (M)' : '소리 켜기 (M)'}>
            {sound ? <Volume2 /> : <VolumeX />}
          </ToolButton>
          <ToolButton onClick={() => void toggleFull()} label="전체 화면 (F)">
            {full ? <Shrink /> : <Expand />}
          </ToolButton>
          <ToolButton onClick={() => onClose(done)} label="닫기 (Esc)">
            <X />
          </ToolButton>
          <span className="mx-1 h-6 w-px bg-white/15" />
          {done ? (
            <PrimaryButton onClick={() => onClose(true)}>
              결과 보기 <ArrowRight />
            </PrimaryButton>
          ) : isAuto ? (
            <PrimaryButton onClick={primary}>
              {paused ? <Play /> : <Pause />}
              {paused ? '계속' : '일시정지'} <kbd>Space</kbd>
            </PrimaryButton>
          ) : (
            <PrimaryButton onClick={primary}>
              다음 <kbd>Space</kbd>
            </PrimaryButton>
          )}
        </div>
      </footer>
    </div>
  )
}

async function toggleFull() {
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  else await document.documentElement.requestFullscreen().catch(() => {})
}

function ToolButton({ children, onClick, label }: { children: ReactNode; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className="flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold text-white/75 transition hover:bg-white/10 hover:text-white [&_svg]:size-[18px]">
      {children}
    </button>
  )
}

function PrimaryButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-ink-900 transition hover:bg-white/90 [&_svg]:size-[18px]">
      {children}
    </button>
  )
}

/** 불참 재추첨: 이름이 빠르게 바뀌다가 새 당첨자에서 멈춘다 */
export function RedrawReveal({
  label,
  order,
  nameMasked,
  last4,
  names,
  sound,
  onClose,
}: {
  label: string
  order: number
  nameMasked: string
  last4: string
  names: string[]
  sound: boolean
  onClose: () => void
}) {
  const [name, setName] = useState('')
  const [landed, setLanded] = useState(false)
  useEffect(() => {
    sfx.setSoundEnabled(sound)
    sfx.drumroll(1.8)
    const t0 = performance.now()
    let id = 0
    const spin = () => {
      const p = (performance.now() - t0) / 1800
      if (p >= 1) {
        setName(nameMasked)
        setLanded(true)
        sfx.pop()
        celebrate(false)
        return
      }
      setName(names[Math.floor(Math.random() * names.length)] ?? '')
      id = window.setTimeout(spin, 40 + p * p * 220)
    }
    spin()
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="pz-stage dark fixed inset-0 z-[100] flex items-center justify-center bg-[#07080c]/95 backdrop-blur-md animate-fade-in" onClick={landed ? onClose : undefined}>
      <div className="redraw" role="dialog" aria-modal="true" aria-live="polite">
        <span className="redraw-kicker">
          {label} 재추첨 · {order}번
        </span>
        <b className={cn(landed && 'landed')}>{name}</b>
        <span className="redraw-num num4">{landed ? last4 : '····'}</span>
        {landed && (
          <button onClick={onClose} className="flex h-12 items-center rounded-2xl bg-white px-6 text-base font-bold text-ink-900">
            확인
          </button>
        )}
      </div>
    </div>
  )
}
