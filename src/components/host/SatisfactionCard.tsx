import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { BarChart3, Check, Copy, Link2, MessageSquareText, MonitorSmartphone, Pencil, RefreshCw, Send, Smile, Smartphone } from 'lucide-react'
import { backend } from '@/lib/backend'
import type { Participant, Room, RoomSurvey, SmsSendResult, SmsStatus, SurveyTemplate } from '@/lib/types'
import { roomPhase } from '@/lib/hooks'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, formatPhoneDigits, PRIZE_PHONE_RE } from '@/lib/utils'
import { defaultSmsMessage, ensureSatisfactionTemplate, findSatisfactionTemplate, satisfactionPreset, smsBytes, surveyLinkUrl } from '@/lib/surveyPresets'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Display'
import { Callout, useToast } from '../ui/Feedback'
import { Checkbox, Segmented } from '../ui/Controls'
import { Modal, useConfirm } from '../ui/Overlay'
import { Field, Textarea } from '../ui/Field'
import { PanelCard } from './RoomPanel'

export const linkIsOpen = (s: RoomSurvey, now = Date.now()) => s.status === 'open' && !!s.link_until && new Date(s.link_until).getTime() > now

const PERIODS = [
  { value: '1', label: '1일' },
  { value: '3', label: '3일' },
  { value: '7', label: '7일' },
] as const

/**
 * [관리] → 만족도 조사.
 * 사후 설문 하나를 골라 링크(/s/:token)로 열고, 문자로 보낸다. 링크는 강의가 끝나도 기한까지 열려 있다.
 * 주소에 ?satisfaction=send 가 붙어 오면(강의 종료 직후 안내) 링크를 7일로 열고 보내기 창을 바로 띄운다.
 */
export function SatisfactionCard({ room, surveys }: { room: Room; surveys: RoomSurvey[] }) {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const phase = roomPhase(room)
  const posts = useMemo(() => surveys.filter((s) => s.timing === 'post'), [surveys])
  const [pickedId, setPickedId] = useState<string | null>(null)
  const survey = posts.find((s) => s.id === pickedId) ?? posts.find((s) => linkIsOpen(s)) ?? posts[posts.length - 1] ?? null
  const [period, setPeriod] = useState<'1' | '3' | '7'>('7')
  const [busy, setBusy] = useState(false)
  const [sendOpen, setSendOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [responses, setResponses] = useState<number | null>(null)
  const [template, setTemplate] = useState<SurveyTemplate | null>(null)
  // 아직 붙인 사후 설문이 없을 때: 저장해 둔 만족도 조사지가 있으면 그걸 쓴다
  const [saved, setSaved] = useState<SurveyTemplate | null | undefined>(undefined)
  useEffect(() => {
    if (survey) return
    backend
      .listSurveyTemplates()
      .then((list) => setSaved(findSatisfactionTemplate(list) ?? null))
      .catch(() => setSaved(null))
  }, [survey?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = saved ?? satisfactionPreset()
  const from = encodeURIComponent(`/host/rooms/${room.id}/manage#satisfaction`)
  const open = survey ? linkIsOpen(survey) : false
  const link = survey?.link_token ? surveyLinkUrl(survey.link_token) : ''

  // 응답 수(강사만)
  useEffect(() => {
    if (!survey) return setResponses(null)
    let alive = true
    backend
      .surveyResults(survey.id)
      .then((r) => alive && setResponses(r.length))
      .catch(() => alive && setResponses(null))
    return () => {
      alive = false
    }
  }, [survey?.id, survey?.link_until, survey?.status, sendOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // 원본 템플릿(문항 고치기·다시 불러오기에 쓴다)
  useEffect(() => {
    if (!survey?.template_id) return setTemplate(null)
    backend.getSurveyTemplate(survey.template_id).then(setTemplate).catch(() => setTemplate(null))
  }, [survey?.template_id])

  // 강의 종료 직후 [만족도 조사 보내기]로 들어오면 링크를 열고 보내기 창을 띄운다.
  const autoDone = useRef(false)
  useEffect(() => {
    if (autoDone.current || params.get('satisfaction') !== 'send' || !survey || phase === 'draft') return
    autoDone.current = true
    params.delete('satisfaction')
    setParams(params, { replace: true })
    ;(async () => {
      if (!linkIsOpen(survey)) {
        try {
          await backend.setSurveyLink(survey.id, 7)
        } catch (e) {
          return toast.show(errorMessage(e), 'danger')
        }
      }
      setSendOpen(true)
    })()
  }, [params, survey, phase]) // eslint-disable-line react-hooks/exhaustive-deps

  async function attachDefault() {
    setBusy(true)
    try {
      const tpl = await ensureSatisfactionTemplate()
      const s = await backend.attachSurvey(room.id, tpl.id, 'post', true)
      setPickedId(s.id)
      toast.show(`‘${tpl.title}’을 사후 설문으로 붙였어요. 문항은 [문항 고치기]에서 바꿀 수 있어요.`)
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function setLink(days: number) {
    if (!survey) return
    setBusy(true)
    try {
      await backend.setSurveyLink(survey.id, days)
      toast.show(days > 0 ? '만족도 조사 링크를 열었어요. 이제 문자로 보내세요.' : '링크를 닫았어요. 더 이상 응답을 받지 않아요.')
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  async function reloadQuestions() {
    if (!survey || !template) return
    setBusy(true)
    try {
      await backend.updateRoomSurvey(survey.id, { title: template.title, description: template.description, questions: template.questions })
      toast.show('고친 문항을 이 강의에 반영했어요.')
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  // 강의 중에 한꺼번에: 조사지를 교육생 화면에 띄운다(링크로 보낼 때와 같은 한 화면 설문).
  async function openInRoom() {
    setBusy(true)
    try {
      let target = survey
      if (!target) {
        const tpl = await ensureSatisfactionTemplate()
        target = await backend.attachSurvey(room.id, tpl.id, 'post', true)
        setPickedId(target.id)
      }
      await backend.updateRoomSurvey(target.id, { status: 'open' })
      toast.show('교육생 화면에 만족도 조사를 띄웠어요. 아직 답하지 않은 교육생에게 참여 창이 떠요.')
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }
  async function closeInRoom() {
    if (!survey) return
    setBusy(true)
    try {
      await backend.updateRoomSurvey(survey.id, { status: 'closed' })
      toast.show(open ? '설문을 닫았어요. 링크도 함께 닫혔어요.' : '설문을 닫았어요.')
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setBusy(false)
    }
  }

  const templateChanged =
    !!template && !!survey && (template.title !== survey.title || JSON.stringify(template.questions) !== JSON.stringify(survey.questions) || template.description !== survey.description)

  return (
    <PanelCard
      title="만족도 조사"
      icon={<Smile />}
      aside={open ? <Badge tone="success" size="sm">링크 받는 중</Badge> : undefined}
    >
      <p className="-mt-2 mb-4 text-[12.5px] leading-relaxed text-fg-3">
        교육이 끝나면 링크를 문자로 보내거나, 강의 중에 교육생 화면에 한꺼번에 띄워 조사해요. 링크는 강의를 종료해도 정한 기간 동안 열려 있고, 강의실에 들어오지 않은 분도 답할 수 있어요.
      </p>

      {!survey ? (
        <div className="space-y-3">
          <div className="rounded-xl bg-surface-2 px-4 py-3.5 text-[13px] leading-relaxed text-fg-2 ring-1 ring-inset ring-line">
            <p className="font-medium text-fg">{saved ? `내 조사지 · ${saved.title}` : '기본 만족도 조사지'}</p>
            <p className="mt-1 text-fg-3">
              {shown.questions
                .map((q) => q.title.replace(/[?.]$/, ''))
                .slice(0, 3)
                .join(' · ')}{' '}
              등 {shown.questions.length}문항
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Button loading={busy} disabled={saved === undefined} icon={<Smile className="size-4 stroke-[1.5]" />} onClick={() => void attachDefault()}>
              {saved ? '이 조사지 쓰기' : '기본 조사지로 바로 쓰기'}
            </Button>
            <Link
              to={saved ? `/host/templates/${saved.id}?from=${from}` : `/host/templates/new?preset=satisfaction&from=${from}`}
              className="flex h-10 items-center justify-center gap-2 rounded-lg bg-surface text-sm font-medium ring-1 ring-inset ring-line-strong hover:bg-surface-2"
            >
              <Pencil className="size-4 stroke-[1.5]" /> 문항 고치기
            </Link>
          </div>
          <p className="text-xs text-fg-3">
            고친 문항은 [설문 템플릿]에 저장돼 다음 강의에도 그대로 쓸 수 있어요. 이 강의에는 사후 설문으로 붙어요.
            {saved && (
              <>
                {' '}
                <Link to={`/host/templates/new?preset=satisfaction&from=${from}`} className="underline decoration-line-strong underline-offset-4 hover:text-fg">
                  기본 문항({satisfactionPreset().questions.length}개)으로 새로 만들기
                </Link>
              </>
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.length > 1 && (
            <Segmented
              size="sm"
              value={survey.id}
              onChange={(v) => setPickedId(v)}
              options={posts.map((p) => ({ value: p.id, label: p.title.length > 12 ? `${p.title.slice(0, 12)}…` : p.title }))}
            />
          )}
          <div className="flex items-start gap-3 rounded-xl px-4 py-3 ring-1 ring-inset ring-line">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium">{survey.title}</p>
              <p className="mt-0.5 text-xs text-fg-3">
                문항 {survey.questions.length}개 · {survey.anonymous ? '익명' : '실명 연결'} · 응답 {responses ?? '—'}명
              </p>
            </div>
            <Link to={`/host/rooms/${room.id}/surveys?s=${survey.id}`} className="flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-fg-2 hover:bg-surface-3 hover:text-fg">
              <BarChart3 className="size-3.5 stroke-[1.5]" /> 결과
            </Link>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {survey.template_id && template ? (
              <Link to={`/host/templates/${survey.template_id}?from=${from}`} className="flex items-center gap-1 text-fg-2 hover:text-fg">
                <Pencil className="size-3.5 stroke-[1.5]" /> 문항 고치기
              </Link>
            ) : (
              <Link to={`/host/templates/new?preset=satisfaction&from=${from}`} className="flex items-center gap-1 text-fg-2 hover:text-fg">
                <Pencil className="size-3.5 stroke-[1.5]" /> 새 조사지 만들기
              </Link>
            )}
            {templateChanged && (
              <button disabled={busy || (responses ?? 0) > 0} onClick={() => void reloadQuestions()} className="flex items-center gap-1 text-fg-2 hover:text-fg disabled:opacity-40" title={(responses ?? 0) > 0 ? '응답을 받은 뒤에는 문항을 바꿀 수 없어요' : undefined}>
                <RefreshCw className="size-3.5 stroke-[1.5]" /> 고친 문항 반영하기
              </button>
            )}
          </div>

          {phase === 'draft' ? (
            <Callout tone="info">강의를 시작하면 교육생 화면에 띄우거나 링크를 열 수 있어요. 강의를 끝낼 때 보내기 안내가 떠요.</Callout>
          ) : open ? (
            <div className="space-y-3">
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(link)
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1600)
                }}
                className="flex w-full items-center gap-2 rounded-lg bg-surface-2 px-3.5 py-2.5 text-left text-[13px] ring-1 ring-inset ring-line hover:ring-fg-3/60"
              >
                {copied ? <Check className="size-4 shrink-0 text-success" /> : <Link2 className="size-4 shrink-0 stroke-[1.5] text-fg-3" />}
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{copied ? '링크를 복사했어요' : link.replace(/^https?:\/\//, '')}</span>
                <Copy className="size-3.5 shrink-0 stroke-[1.5] text-fg-3" />
              </button>
              <p className="text-xs text-fg-3">{formatDateTime(survey.link_until)}까지 응답을 받아요.</p>
              <div className="flex gap-2">
                <Button className="flex-1" icon={<Send className="size-4 stroke-[1.5]" />} onClick={() => setSendOpen(true)}>
                  문자 보내기
                </Button>
                <Button variant="secondary" loading={busy} onClick={() => void setLink(0)}>
                  링크 닫기
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {survey.link_until && <p className="text-xs text-fg-3">링크가 닫혀 있어요({formatDateTime(survey.link_until)}에 닫힘). 다시 열면 같은 주소로 받아요.</p>}
              <div className="flex items-center gap-2">
                <span className="text-[13px] text-fg-2">응답 기간</span>
                <Segmented size="sm" value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ ...p }))} />
              </div>
              <Button block loading={busy} icon={<Link2 className="size-4 stroke-[1.5]" />} onClick={() => void setLink(Number(period))}>
                링크 열고 보내기 준비
              </Button>
              <p className="text-xs text-fg-3">응답 정보는 강의 종료 7일 뒤 파기되므로, 링크도 그때까지만 열 수 있어요.</p>
            </div>
          )}
        </div>
      )}

      {phase === 'live' && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-[13px] font-medium">강의 중에 한꺼번에 조사하기</p>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            링크로 보낼 때와 같은 한 화면 설문을 지금 교육생 화면에 띄워요. 아직 답하지 않은 교육생에게 참여 창이 뜨고, 응답은 [설문 결과]에 함께 모여요.
          </p>
          {survey?.status === 'open' ? (
            <div className="mt-3 flex items-center gap-2">
              <Badge tone="success" size="sm">교육생 화면에 띄우는 중</Badge>
              <Button size="sm" variant="secondary" loading={busy} onClick={() => void closeInRoom()}>
                설문 닫기
              </Button>
            </div>
          ) : (
            <Button className="mt-3" size="sm" loading={busy} icon={<MonitorSmartphone className="size-4 stroke-[1.5]" />} onClick={() => void openInRoom()}>
              {survey ? '지금 교육생 화면에 띄우기' : '기본 조사지를 교육생 화면에 띄우기'}
            </Button>
          )}
        </div>
      )}

      {survey && open && <SendSmsModal open={sendOpen} onClose={() => setSendOpen(false)} room={room} survey={survey} />}
    </PanelCard>
  )
}

// ---------------------------------------------------------------------------
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** 줄바꿈·쉼표·공백으로 나눈 번호를 숫자만 남겨 고른다 */
function parsePhones(raw: string) {
  const valid: string[] = []
  const invalid: string[] = []
  for (const part of raw.split(/[\n,;\t]+/)) {
    const t = part.trim()
    if (!t) continue
    const d = t.replace(/[^0-9]/g, '')
    if (PRIZE_PHONE_RE.test(d)) valid.push(d)
    else invalid.push(t)
  }
  return { valid, invalid }
}

function SendSmsModal({ open, onClose, room, survey }: { open: boolean; onClose: () => void; room: Room; survey: RoomSurvey }) {
  const toast = useToast()
  const confirm = useConfirm()
  const link = surveyLinkUrl(survey.link_token ?? '')
  const [status, setStatus] = useState<SmsStatus | null>(null)
  const [participants, setParticipants] = useState<Participant[] | null>(null)
  const [includeParticipants, setIncludeParticipants] = useState(true)
  const [extra, setExtra] = useState('')
  const [message, setMessage] = useState(() => defaultSmsMessage(room.title, link, survey.link_until))
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<SmsSendResult | null>(null)

  useEffect(() => {
    if (!open) return
    setResult(null)
    setMessage(defaultSmsMessage(room.title, link, survey.link_until))
    backend.smsStatus().then(setStatus).catch(() => setStatus({ configured: false, sender: null }))
    backend
      .listParticipants(room.id)
      .then(setParticipants)
      .catch(() => setParticipants([]))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const withPhone = (participants ?? []).filter((p) => p.phone)
  const parsed = parsePhones(extra)
  const recipients = useMemo(() => {
    const set = new Set<string>()
    if (includeParticipants) for (const p of withPhone) set.add(p.phone!.replace(/[^0-9]/g, ''))
    for (const p of parsed.valid) set.add(p)
    return [...set].filter((p) => PRIZE_PHONE_RE.test(p))
  }, [includeParticipants, withPhone, parsed.valid])
  const bytes = smsBytes(message)
  const hasLink = message.includes(survey.link_token ?? '\u0000')
  const tooLong = bytes > 2000
  const smsHref = recipients.length
    ? isIOS()
      ? `sms:/open?addresses=${recipients.join(',')}&body=${encodeURIComponent(message)}`
      : `sms:${recipients.join(',')}?body=${encodeURIComponent(message)}`
    : isIOS()
      ? `sms:&body=${encodeURIComponent(message)}`
      : `sms:?body=${encodeURIComponent(message)}`

  async function send() {
    if (!recipients.length) return toast.show('보낼 휴대폰 번호가 없어요.', 'danger')
    const ok = await confirm({
      title: `${recipients.length}명에게 문자를 보낼까요?`,
      description: status?.demo ? '데모 모드라 실제로 보내지는 않아요.' : `${bytes > 90 ? '장문(LMS)' : '단문(SMS)'}으로 보내요. 보낸 문자는 되돌릴 수 없고 발송 비용이 들어요.`,
      confirmText: '보내기',
    })
    if (!ok) return
    setSending(true)
    try {
      const r = await backend.sendSurveySms({ roomSurveyId: survey.id, message, phones: parsed.valid, includeParticipants })
      setResult(r)
      toast.show(r.failed ? `${r.accepted}명에게 보냈고 ${r.failed}명은 실패했어요.` : `${r.accepted}명에게 보냈어요.`)
    } catch (e) {
      toast.show(errorMessage(e), 'danger')
    } finally {
      setSending(false)
    }
  }

  async function copy(text: string, label: string) {
    await navigator.clipboard.writeText(text)
    toast.show(`${label}을 복사했어요.`)
  }

  const canAuto = !!status?.configured
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="만족도 조사 문자 보내기"
      description={`${formatDateTime(survey.link_until)}까지 열려 있는 링크를 보내요.`}
      footer={
        <div className="flex w-full flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            닫기
          </Button>
          {canAuto && (
            <Button loading={sending} disabled={!recipients.length || !hasLink || tooLong} icon={<Send className="size-4 stroke-[1.5]" />} onClick={() => void send()}>
              {recipients.length}명에게 문자 보내기
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <Field label="받는 사람" hint={`중복 번호는 한 번만 보내요. 지금 ${recipients.length}명`}>
          <div className="space-y-3">
            <Checkbox checked={includeParticipants} onChange={setIncludeParticipants}>
              <span className="text-[13.5px]">
                등록한 참석자 중 휴대폰 번호를 남긴 분 <b>{participants === null ? '…' : withPhone.length}명</b>
                {participants && participants.length > withPhone.length && <span className="text-fg-3"> (전체 {participants.length}명)</span>}
              </span>
            </Checkbox>
            {participants !== null && withPhone.length === 0 && (
              <p className="text-xs leading-relaxed text-fg-3">
                {room.collect_phone ? '아직 번호를 남긴 참석자가 없어요.' : '참석자 등록에서 휴대폰 번호를 받지 않았어요. 다음 강의부터 [참석자 등록] 설정에서 휴대폰 번호 받기를 켜면 여기에 자동으로 들어와요.'} 아래에 번호를 직접 넣어도 돼요.
              </p>
            )}
            {room.phone_purpose && withPhone.length > 0 && <p className="text-xs text-fg-3">참석자가 동의한 이용 목적: {room.phone_purpose}</p>}
            <Textarea value={extra} onChange={(e) => setExtra(e.target.value)} rows={2} placeholder="번호 직접 넣기: 01012345678, 010-2345-6789 (줄바꿈·쉼표로 구분)" />
            {parsed.invalid.length > 0 && <p className="text-xs text-danger">번호 형식이 아닌 {parsed.invalid.length}개는 빼고 보내요: {parsed.invalid.slice(0, 3).join(', ')}</p>}
          </div>
        </Field>

        <Field
          label="문자 내용"
          aside={
            <span className={tooLong ? 'text-xs text-danger' : 'text-xs text-fg-3'}>
              {bytes > 90 ? '장문' : '단문'} {bytes.toLocaleString()}/{bytes > 90 ? '2,000' : '90'}바이트
            </span>
          }
          error={!hasLink ? '만족도 조사 링크가 문자에 들어 있어야 해요.' : null}
        >
          <Textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxRows={10} />
        </Field>

        {result && (
          <Callout tone={result.failed ? 'warning' : 'success'} title={`${result.accepted}명에게 보냈어요${result.failed ? `, ${result.failed}명 실패` : ''}`}>
            {result.failures.length > 0 && <span className="text-xs">{result.failures.map((f) => `${f.to} ${f.reason}`).join(' · ')}</span>}
            {status?.demo && <span className="text-xs">데모 모드라 실제로 보내지는 않았어요.</span>}
          </Callout>
        )}

        {status && !canAuto && (
          <Callout tone="info" title="문자 자동 발송이 아직 설정되지 않았어요">
            아래 방법으로 직접 보낼 수 있어요. 버튼 한 번으로 보내려면 관리자가 문자 발송 서비스(SOLAPI) 키와 발신번호를 등록해 주세요(README ‘만족도 조사 문자’).
          </Callout>
        )}
        {status?.demo && !result && <p className="text-xs text-fg-3">데모 모드에서는 [문자 보내기]를 눌러도 실제로 보내지 않아요.</p>}

        <div>
          <p className="mb-2 text-[13px] font-medium">{canAuto ? '직접 보내기' : '이렇게 보내세요'}</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <a href={smsHref} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-surface text-[13px] font-medium ring-1 ring-inset ring-line-strong hover:bg-surface-2">
              <Smartphone className="size-4 stroke-[1.5]" /> 휴대폰 문자 앱
            </a>
            <Button variant="secondary" icon={<MessageSquareText className="size-4 stroke-[1.5]" />} onClick={() => void copy(message, '문자 내용')}>
              내용 복사
            </Button>
            <Button variant="secondary" disabled={!recipients.length} icon={<Copy className="size-4 stroke-[1.5]" />} onClick={() => void copy(recipients.map(formatPhoneDigits).join('\n'), '번호 목록')}>
              번호 복사
            </Button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-fg-3">
            휴대폰에서 이 화면을 열면 [휴대폰 문자 앱]이 받는 사람과 내용을 채워서 열어요(단체 문자). 카카오톡 단체방이나 메일에는 [내용 복사] 후 붙여 넣으세요.
          </p>
        </div>
      </div>
    </Modal>
  )
}
