import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { CheckCircle2, Smile } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { SurveyAnswer, SurveyLinkLookup } from '@/lib/types'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/utils'
import { useDocumentTitle } from '@/lib/hooks'
import { Button } from '@/components/ui/Button'
import { Logo } from '@/components/ui/Display'
import { BallLoader, useToast } from '@/components/ui/Feedback'
import { SurveyForm, isAnswered, validateSurvey } from '@/components/survey/SurveyForm'
import { HumanCheck, TURNSTILE_KEY, dropStaleAnonSession, isStaleSessionError } from '@/components/rally/HumanCheck'

type Phase = 'auth' | 'lookup' | 'ready' | 'notfound' | 'error'

/**
 * 만족도 조사 링크(/s/:token) — 강의가 끝난 뒤 문자·단체 대화방으로 받은 링크로 여는 설문.
 * 강의실에 입장하지 않았어도 답할 수 있고, 같은 브라우저로 다시 열면 낸 답을 보고 고칠 수 있다.
 */
export default function SurveyLink() {
  const { token = '' } = useParams()
  const toast = useToast()
  const [phase, setPhase] = useState<Phase>('auth')
  const [info, setInfo] = useState<SurveyLinkLookup | null>(null)
  const [answers, setAnswers] = useState<Record<string, SurveyAnswer>>({})
  const [submittedAt, setSubmittedAt] = useState<string | null>(null)
  const [editing, setEditing] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [needsClick, setNeedsClick] = useState(false)
  useDocumentTitle(info ? info.title : '만족도 조사')

  const recovered = useRef(false)
  const signInRef = useRef<(captcha?: string) => Promise<void>>(async () => {})

  const load = useCallback(async () => {
    setPhase('lookup')
    try {
      const r = await backend.lookupSurveyLink(token)
      if (!r) return setPhase('notfound')
      setInfo(r)
      if (r.mine) {
        setAnswers(r.mine.answers)
        setSubmittedAt(r.mine.submitted_at)
        setEditing(false)
      }
      setPhase('ready')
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

  const progress = useMemo(() => {
    if (!info?.questions.length) return 0
    return info.questions.filter((q) => isAnswered(q, answers[q.id])).length / info.questions.length
  }, [info, answers])

  async function submit() {
    if (!info) return
    const e = validateSurvey(info.questions, answers)
    setErrors(e)
    const first = Object.keys(e)[0]
    if (first) {
      document.getElementById(`q-${first}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    setSaving(true)
    try {
      const r = await backend.submitSurveyLink(token, answers)
      toast.show(submittedAt ? '답변을 고쳤어요.' : '제출했어요. 감사합니다!')
      setSubmittedAt(r.submitted_at)
      setEditing(false)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (err) {
      toast.show(errorMessage(err), 'danger')
      if (String((err as Error)?.message).includes('마감')) void load()
    } finally {
      setSaving(false)
    }
  }

  const open = !!info?.open
  const showSubmit = phase === 'ready' && open && editing && !preview

  return (
    <div className="min-h-dvh bg-bg pb-28">
      {phase === 'ready' && info && open && (
        <div className="sticky top-0 z-30 h-[3px] bg-surface-3">
          <div className="h-full bg-gradient-to-r from-pong-500 to-reply-500 transition-[width] duration-500" style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      <div className="mx-auto max-w-[640px] px-5 pt-5">
        <Link to="/" aria-label="처음으로" className="inline-flex">
          <Logo size="sm" />
        </Link>

        {(phase === 'auth' || phase === 'lookup') && (
          <>
            <BallLoader label="설문을 여는 중" className={needsClick ? 'min-h-[16dvh]' : 'min-h-[60dvh]'} />
            {phase === 'auth' && TURNSTILE_KEY && <HumanCheck onDone={(t) => void signIn(t)} onInteractive={() => setNeedsClick(true)} />}
          </>
        )}

        {(phase === 'notfound' || phase === 'error') && (
          <div className="flex min-h-[70dvh] flex-col justify-center">
            <p className="eyebrow">만족도 조사</p>
            <h1 className="mt-3 text-[26px] font-extralight tracking-[-0.03em]">{phase === 'notfound' ? '설문을 찾을 수 없어요' : '설문을 열지 못했어요'}</h1>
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

        {phase === 'ready' && info && (
          <>
            <header className="mt-8 border-b border-line pb-6">
              <p className="eyebrow flex items-center gap-1.5">
                <Smile className="size-3.5 stroke-[1.6]" /> {info.room_title}
              </p>
              <h1 className="mt-2 text-[24px] font-light leading-snug tracking-[-0.03em]">{info.title}</h1>
              {info.description && <p className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-fg-2">{info.description}</p>}
              <p className="mt-3 text-[13px] text-fg-3">
                {info.anonymous ? '응답은 누가 썼는지 알 수 없게 집계돼요.' : '응답이 참석자 등록 정보와 함께 저장될 수 있어요.'}
                {open && info.link_until && ` ${formatDateTime(info.link_until)}까지 답하고 고칠 수 있어요.`}
              </p>
            </header>

            {preview && (
              <p className="mt-6 rounded-lg bg-surface-2 px-3.5 py-2.5 text-[13px] text-fg-2 ring-1 ring-inset ring-line">
                강사 계정으로 연 미리 보기예요. 응답자에게는 이 화면이 그대로 보이고, 여기서는 제출되지 않아요.
              </p>
            )}

            {!open && (
              <div className="mt-8">
                <h2 className="text-[19px] font-light">설문이 마감되었어요</h2>
                <p className="mt-2 text-[14px] leading-relaxed text-fg-2">
                  {submittedAt ? '보내 주신 답은 잘 받았어요. 감사합니다.' : '궁금한 점은 진행자에게 문의해 주세요.'}
                  {!submittedAt && info.contact && ` (${info.contact})`}
                </p>
              </div>
            )}

            {submittedAt && !editing && (
              <div className="mt-6 flex animate-pop-in items-center gap-3 rounded-2xl bg-success-soft px-4 py-3.5 ring-1 ring-inset ring-success/25">
                <CheckCircle2 className="size-5 shrink-0 text-success" />
                <div className="flex-1 text-sm">
                  <p className="font-bold">제출했어요. 감사합니다!</p>
                  <p className="text-[13px] text-fg-2">{formatDateTime(submittedAt)}</p>
                </div>
                {open && (
                  <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                    답 고치기
                  </Button>
                )}
              </div>
            )}

            {(open || submittedAt) && (
              <div className="mt-6">
                <SurveyForm questions={info.questions} answers={answers} onChange={setAnswers} errors={errors} disabled={!open || !editing || preview} />
              </div>
            )}
          </>
        )}
      </div>

      {showSubmit && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-gradient-to-t from-bg via-bg to-transparent pt-6">
          <div className="mx-auto max-w-[640px] px-4 pb-[max(env(safe-area-inset-bottom),14px)]">
            <Button size="xl" block variant="pong" loading={saving} onClick={() => void submit()}>
              {submittedAt ? '고친 답 제출하기' : '제출하기'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
