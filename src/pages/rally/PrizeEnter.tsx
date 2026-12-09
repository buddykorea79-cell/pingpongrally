import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Check, ChevronDown, Gift } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { PrizeEntry, PrizeLookup } from '@/lib/types'
import { errorMessage } from '@/lib/errors'
import { cn, digitsOnly, formatDateTime, formatPhoneDigits, PRIZE_PHONE_RE } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/hooks'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/ui/Display'
import { BallLoader, useToast } from '@/components/ui/Feedback'
import { Field, Input } from '@/components/ui/Field'
import { Checkbox } from '@/components/ui/Controls'
import { useConfirm } from '@/components/ui/Overlay'
import { HumanCheck, TURNSTILE_KEY, dropStaleAnonSession, isStaleSessionError } from '@/components/rally/HumanCheck'
import { STORAGE_LOCATION } from '@/components/rally/Consent'

type Phase = 'auth' | 'lookup' | 'form' | 'done' | 'notfound' | 'error'

/** 추첨번호 = 휴대폰 뒷 4자리 */
const last4 = (phone: string) => phone.slice(-4)

/**
 * 경품 응모(/p/:token) — 진행자가 띄운 QR이나 링크로 여는 폼.
 * 같은 브라우저로 다시 열면 응모 내용을 확인·수정·삭제할 수 있다.
 */
export default function PrizeEnter() {
  const { token = '' } = useParams()
  const toast = useToast()
  const confirm = useConfirm()
  const [phase, setPhase] = useState<Phase>('auth')
  const [info, setInfo] = useState<PrizeLookup | null>(null)
  const [mine, setMine] = useState<PrizeEntry | null>(null)
  const [preview, setPreview] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  // 봇 확인이 상자를 눌러 달라고 하면 로딩 공을 줄여 상자가 첫 화면에 보이게 한다
  const [needsClick, setNeedsClick] = useState(false)
  useDocumentTitle(info ? `경품 응모 · ${info.title}` : '경품 응모')

  // 지워졌거나 만료된 익명 세션으로 막히면 한 번만 새로 들어온다.
  const recovered = useRef(false)
  const signInRef = useRef<(captcha?: string) => Promise<void>>(async () => {})

  const load = useCallback(async () => {
    setPhase('lookup')
    try {
      const r = await backend.lookupPrize(token)
      if (!r) return setPhase('notfound')
      setInfo(r)
      const p = await backend.getMyPrizeEntry(r.room_id).catch(() => null)
      setMine(p)
      setPhase(p ? 'done' : 'form')
    } catch (e) {
      if (!recovered.current && isStaleSessionError(e) && (await dropStaleAnonSession())) {
        recovered.current = true
        setPreview(false)
        if (TURNSTILE_KEY) setPhase('auth')
        else void signInRef.current()
        return
      }
      setFatal(errorMessage(e))
      setPhase('error')
    }
  }, [token])

  const signIn = useCallback(
    async (captcha?: string) => {
      setPhase('lookup')
      try {
        await backend.signInAnonymously(captcha)
      } catch (e) {
        setFatal(errorMessage(e))
        setPhase('error')
        return
      }
      await load()
    },
    [load],
  )
  signInRef.current = signIn

  useEffect(() => {
    let alive = true
    backend
      .getSession()
      .catch(() => null)
      .then((s) => {
        if (!alive) return
        if (s) {
          setPreview(!s.isAnonymous)
          void load()
        } else if (!TURNSTILE_KEY) void signIn()
      })
    return () => {
      alive = false
    }
  }, [load, signIn])

  async function withdraw() {
    if (!info) return
    const ok = await confirm({
      title: '응모를 취소할까요?',
      description: '입력한 정보가 바로 지워지고 동의도 철회돼요. 추첨 대상에서 빠져요.',
      confirmText: '응모 취소',
      tone: 'danger',
    })
    if (!ok) return
    try {
      await backend.deleteMyPrizeEntry(info.room_id)
      setMine(null)
      setPhase('form')
      toast.show('응모를 취소했어요.')
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    }
  }

  const open = info?.prize_entry === 'open' && info.room_status !== 'closed'

  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto max-w-[520px] px-5 pb-16 pt-5">
        <Link to="/" aria-label="처음으로" className="inline-flex">
          <Logo size="sm" />
        </Link>

        {(phase === 'auth' || phase === 'lookup') && (
          <>
            <BallLoader label="응모 폼을 여는 중" className={needsClick ? 'min-h-[16dvh]' : 'min-h-[60dvh]'} />
            {phase === 'auth' && TURNSTILE_KEY && <HumanCheck onDone={(t) => void signIn(t)} onInteractive={() => setNeedsClick(true)} />}
          </>
        )}

        {(phase === 'notfound' || phase === 'error') && (
          <div className="flex min-h-[70dvh] flex-col justify-center">
            <p className="eyebrow">경품 응모</p>
            <h1 className="mt-3 text-[26px] font-extralight tracking-[-0.03em]">{phase === 'notfound' ? '응모 폼을 찾을 수 없어요' : '폼을 열지 못했어요'}</h1>
            <p className="mt-3 text-[15px] leading-relaxed text-fg-2">{phase === 'notfound' ? '받은 링크를 다시 확인하거나 진행자에게 문의해 주세요.' : fatal}</p>
            {phase === 'error' && (
              <div className="mt-8">
                <Button variant="ghost" onClick={() => location.reload()}>
                  다시 시도
                </Button>
              </div>
            )}
          </div>
        )}

        {info && (phase === 'form' || phase === 'done') && (
          <>
            <header className="mt-8 border-b border-line pb-6">
              <p className="eyebrow flex items-center gap-1.5">
                <Gift className="size-3.5 stroke-[1.6]" /> 경품 응모
              </p>
              <h1 className="mt-2 text-[24px] font-light leading-snug tracking-[-0.03em]">{info.title}</h1>
              <p className="mt-2 text-[13.5px] text-fg-3">추첨 화면에는 가린 이름과 휴대폰 뒷 4자리(추첨번호)만 보여요.</p>
            </header>

            {preview && (
              <p className="mt-6 rounded-lg bg-surface-2 px-3.5 py-2.5 text-[13px] text-fg-2 ring-1 ring-inset ring-line">
                강사 계정으로 연 미리 보기예요. 응모자에게는 이 화면이 그대로 보이고, 여기서는 제출되지 않아요.
              </p>
            )}

            {phase === 'done' && mine ? (
              <Done info={info} mine={mine} onEdit={open ? () => setPhase('form') : undefined} onWithdraw={() => void withdraw()} />
            ) : open ? (
              <EntryForm
                info={info}
                initial={mine}
                token={token}
                disabled={preview}
                onCancel={mine ? () => setPhase('done') : undefined}
                onDone={(p) => {
                  setMine(p)
                  setPhase('done')
                  window.scrollTo({ top: 0 })
                }}
              />
            ) : (
              <div className="mt-10">
                <h2 className="text-[19px] font-light">{info.prize_entry === 'closed' || info.room_status === 'closed' ? '응모가 마감되었어요' : '아직 응모를 받지 않아요'}</h2>
                <p className="mt-2 text-[14px] leading-relaxed text-fg-2">궁금한 점은 진행자에게 문의해 주세요.{info.contact && ` (${info.contact})`}</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Done({ info, mine, onEdit, onWithdraw }: { info: PrizeLookup; mine: PrizeEntry; onEdit?: () => void; onWithdraw: () => void }) {
  return (
    <div className="mt-10 animate-fade-up">
      <span className="flex size-11 items-center justify-center rounded-full text-success ring-1 ring-success/40">
        <Check className="size-5 stroke-[1.5]" />
      </span>
      <h2 className="mt-5 text-[24px] font-extralight tracking-[-0.03em]">응모했어요</h2>
      <p className="mt-2 text-[14.5px] leading-relaxed text-fg-2">
        내 추첨번호는 <b className="tabular font-semibold text-fg">{last4(mine.phone)}</b> 이에요. 추첨 화면에 이 번호가 뜨면 당첨이에요!
      </p>

      <dl className="mt-7 divide-y divide-line rounded-xl ring-1 ring-line">
        <Row label="성명" value={mine.name} />
        <Row label="소속" value={[info.collect_org ? mine.org : '', mine.dept].filter(Boolean).join(' · ')} />
        <Row label="휴대폰" value={formatPhoneDigits(mine.phone)} />
        <Row label="자동 파기" value={info.purge_pii_at ? formatDateTime(info.purge_pii_at) : '강의 종료 7일 뒤'} />
      </dl>

      <div className="mt-4 flex gap-1 text-[13px]">
        {onEdit && (
          <button onClick={onEdit} className="rounded-md px-2 py-1.5 text-fg-2 hover:bg-surface-3 hover:text-fg">
            정보 고치기
          </button>
        )}
        <button onClick={onWithdraw} className="rounded-md px-2 py-1.5 text-fg-3 hover:bg-surface-3 hover:text-danger">
          응모 취소(동의 철회)
        </button>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-4 px-4 py-3 text-[14px]">
      <dt className="w-16 shrink-0 text-fg-3">{label}</dt>
      <dd className="tabular min-w-0 flex-1 truncate">{value}</dd>
    </div>
  )
}

function EntryForm({
  info,
  initial,
  token,
  disabled,
  onDone,
  onCancel,
}: {
  info: PrizeLookup
  initial: PrizeEntry | null
  token: string
  disabled?: boolean
  onDone: (p: PrizeEntry) => void
  onCancel?: () => void
}) {
  const toast = useToast()
  const [org, setOrg] = useState(initial?.org ?? '')
  const [dept, setDept] = useState(initial?.dept ?? '')
  const [name, setName] = useState(initial?.name ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [phoneWarn, setPhoneWarn] = useState(false)
  const [agree, setAgree] = useState(false)
  const [showTerms, setShowTerms] = useState(false)
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)

  const errors = {
    org: info.collect_org && !org.trim() ? '소속 기관을 입력해 주세요.' : null,
    dept: !dept.trim() ? '부서를 입력해 주세요.' : null,
    name: !name.trim() ? '성명을 입력해 주세요.' : null,
    phone: !phone ? '휴대폰 번호를 입력해 주세요.' : !PRIZE_PHONE_RE.test(phone) ? '010으로 시작하는 휴대폰 번호를 숫자만 입력해 주세요.' : null,
  }
  const valid = !errors.org && !errors.dept && !errors.name && !errors.phone && agree
  const items = [info.collect_org && '소속 기관', '부서', '성명', '휴대폰 번호'].filter(Boolean).join(', ')
  const controller = info.controller_name || '진행자'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (!valid || disabled) return
    setBusy(true)
    try {
      const p = await backend.enterPrize(token, { org, dept, name, phone, consent: true })
      onDone(p)
    } catch (err) {
      toast.show(errorMessage(err), 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 animate-fade-up space-y-6">
      {info.collect_org && (
        <Field label="소속 기관" htmlFor="org" error={touched ? errors.org : null}>
          <Input id="org" value={org} onChange={(e) => setOrg(e.target.value)} maxLength={60} placeholder="예: 행정안전부" autoComplete="organization" inputSize="lg" />
        </Field>
      )}
      <Field label="부서" htmlFor="dept" error={touched ? errors.dept : null}>
        <Input id="dept" value={dept} onChange={(e) => setDept(e.target.value)} maxLength={60} placeholder="예: 디지털정부국" inputSize="lg" />
      </Field>
      <Field label="성명" htmlFor="name" error={touched ? errors.name : null}>
        <Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="홍길동" autoComplete="name" inputSize="lg" />
      </Field>
      <Field
        label="휴대폰 번호"
        htmlFor="phone"
        error={touched || phone.length >= 10 ? errors.phone : null}
        hint={phoneWarn ? '숫자만 입력할 수 있어요. 하이픈(-)이나 공백은 빼고 입력해 주세요.' : '숫자만 입력해 주세요. 뒷 4자리가 추첨번호가 돼요.'}
      >
        <Input
          id="phone"
          type="tel"
          inputMode="numeric"
          pattern="[0-9]*"
          value={phone}
          onChange={(e) => {
            const raw = e.target.value
            setPhoneWarn(/[^0-9]/.test(raw))
            setPhone(digitsOnly(raw))
          }}
          placeholder="01012345678"
          autoComplete="tel"
          inputSize="lg"
          className="tabular"
        />
      </Field>

      <div className={cn('rounded-xl ring-1 transition-colors', touched && !agree ? 'ring-danger/60' : 'ring-line')}>
        <div className="p-4">
          <Checkbox checked={agree} onChange={setAgree}>
            <span className="text-[14.5px]">개인정보 수집·이용에 동의합니다</span> <span className="text-ping-500">(필수)</span>
            <span className="mt-1 block text-[12.5px] leading-relaxed text-fg-3">
              {controller} · 경품 추첨·당첨 안내 · {items} · 강의 종료 7일 뒤 자동 파기
            </span>
          </Checkbox>
        </div>
        <button type="button" onClick={() => setShowTerms((v) => !v)} className="flex w-full items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] text-fg-3 hover:text-fg">
          동의 내용 전체 보기
          <ChevronDown className={cn('size-3.5 stroke-[1.5] transition-transform', showTerms && 'rotate-180')} />
        </button>
        {showTerms && (
          <div className="animate-fade-in space-y-4 border-t border-line p-4 text-[13.5px] leading-relaxed text-fg-2">
            <p className="text-fg">[필수] 개인정보 수집·이용 동의</p>
            <p>
              {controller}은(는) 「{info.title}」 경품 추첨을 위해 아래와 같이 개인정보를 수집·이용합니다.
            </p>
            <dl className="divide-y divide-line overflow-hidden rounded-lg ring-1 ring-inset ring-line">
              {[
                ['수집·이용 목적', '경품 추첨, 당첨자 확인 및 경품 전달 안내'],
                ['수집 항목', items],
                ['보유·이용 기간', '교육 종료 후 7일(이후 자동 파기)'],
              ].map(([k, v]) => (
                <div key={k} className="flex gap-3 px-3.5 py-2.5 text-[13px]">
                  <dt className="w-[88px] shrink-0 text-fg-3">{k}</dt>
                  <dd className="min-w-0 flex-1 text-fg">{v}</dd>
                </div>
              ))}
            </dl>
            <p>귀하는 동의를 거부할 권리가 있습니다. 동의하지 않으면 경품 추첨에 참여할 수 없으며, 강의 참여에는 제한이 없습니다.</p>
            <ul className="space-y-1.5 text-[13px]">
              {[
                '추첨 화면에는 가린 이름(홍*동)과 휴대폰 뒷 4자리만 표시됩니다.',
                `수집한 정보는 ${STORAGE_LOCATION} 서버에 저장되고 진행자만 열람합니다.`,
                '같은 휴대폰 번호로는 한 번만 응모할 수 있고, 이 링크를 다시 열면 응모 내용을 확인·수정·취소할 수 있습니다.',
                `문의: ${info.contact || '진행자에게 문의해 주세요'}`,
              ].map((t) => (
                <li key={t} className="flex gap-2">
                  <span className="mt-[9px] h-px w-2 shrink-0 bg-fg-3" />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {touched && !agree && <p className="-mt-3 text-[13px] text-danger">필수 항목에 동의해야 응모할 수 있어요.</p>}

      <div className="flex gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="ghost" size="xl" onClick={onCancel}>
            취소
          </Button>
        )}
        <Button type="submit" size="xl" className="flex-1" loading={busy} disabled={disabled}>
          {initial ? '저장하기' : '응모하기'}
        </Button>
      </div>
    </form>
  )
}
