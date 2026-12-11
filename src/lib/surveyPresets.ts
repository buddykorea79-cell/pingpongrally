import { backend } from './backend'
import type { PingSet, PingSetItem, SurveyQuestion, SurveyTemplate } from './types'

/**
 * 기본 만족도 조사지. 어느 교육에나 쓸 수 있는 일반 문항으로 시작하고,
 * 강사가 설문 편집기에서 문항을 고치거나 더하고 뺄 수 있다.
 * 크루 결정(2026-12-11): 객관식은 필수·주관식은 선택, '기타' 선택지 없음, 모든 객관식은 5번째(5점)가 가장 좋은 답.
 */
export const SATISFACTION_TITLE = '만족도 조사'

const agree = { min: 1, max: 5, minLabel: '전혀 그렇지 않다', maxLabel: '매우 그렇다' }
const satisfied = { min: 1, max: 5, minLabel: '매우 불만족', maxLabel: '매우 만족' }

export function satisfactionPreset(): Pick<SurveyTemplate, 'title' | 'description' | 'questions'> {
  const questions: SurveyQuestion[] = [
    { id: 'sat_overall', type: 'scale', title: '이번 교육에 전반적으로 얼마나 만족하셨나요?', required: true, scale: satisfied },
    { id: 'sat_instructor', type: 'scale', title: '강사의 설명과 진행이 이해하기 쉬웠나요?', required: true, scale: agree },
    { id: 'sat_env', type: 'scale', title: '교육 장소·장비·운영(안내, 시간 지키기 등)에 만족하셨나요?', required: true, scale: satisfied },
    { id: 'sat_material', type: 'scale', title: '교육 자료와 실습이 충분하고 알찼나요?', required: true, scale: agree },
    // 5번째 '적당했다'가 5점(가장 좋음)
    { id: 'sat_time', type: 'single', title: '교육 시간(분량)은 어땠나요?', required: true, options: ['너무 길었다', '너무 짧았다', '조금 길었다', '조금 짧았다', '적당했다'], allowOther: false },
    { id: 'sat_improve', type: 'long', title: '아쉬웠던 점이나 바라는 점을 자유롭게 적어 주세요.', required: false, maxLength: 1000 },
    { id: 'sat_next', type: 'short', title: '앞으로 듣고 싶은 교육 주제가 있다면 적어 주세요.', required: false, maxLength: 100 },
  ]
  return {
    title: SATISFACTION_TITLE,
    description: '교육에 참여해 주셔서 감사합니다. 더 나은 교육을 위해 솔직한 의견을 남겨 주세요. 약 1분 걸리고, 응답은 익명으로 집계됩니다.',
    questions,
  }
}

/**
 * 설문 문항을 핑 템플릿 항목으로 바꾼다(강의 중 핑으로 진행할 때).
 * 척도·객관식 → 퀵폴(1점~5점, 5점이 가장 좋음), 주관식 → 핑(교육생이 퐁으로 답함).
 */
export function surveyToPingItems(questions: SurveyQuestion[]): PingSetItem[] {
  return questions.map((q) => {
    if (q.type === 'scale') {
      const min = q.scale?.min ?? 1
      const max = Math.min(q.scale?.max ?? 5, min + 5)
      const hint = q.scale?.minLabel || q.scale?.maxLabel ? ` (${min}점 ${q.scale?.minLabel ?? ''} ~ ${max}점 ${q.scale?.maxLabel ?? ''})` : ''
      return {
        type: 'poll',
        content: `${q.title}${hint}`,
        attachments: [],
        meta: { options: Array.from({ length: max - min + 1 }, (_, i) => ({ id: `o${i + 1}`, label: `${min + i}점` })), multiple: false, show_results: 'after_close' },
      }
    }
    if ((q.type === 'single' || q.type === 'multiple') && (q.options?.length ?? 0) >= 2) {
      return {
        type: 'poll',
        content: q.title,
        attachments: [],
        meta: { options: q.options!.slice(0, 6).map((label, i) => ({ id: `o${i + 1}`, label })), multiple: q.type === 'multiple', show_results: 'after_close' },
      }
    }
    return { type: 'ping', content: `${q.title}${q.required ? '' : ' (선택)'}`, attachments: [] }
  })
}

/** 핑 템플릿에 '만족도 조사' 묶음이 없으면 기본 문항으로 넣는다(지운 뒤에는 다시 넣지 않음). */
export async function ensureSatisfactionPingSet(sets: PingSet[]): Promise<PingSet[]> {
  if (sets.some((s) => s.title === SATISFACTION_TITLE)) return sets
  const session = await backend.getSession().catch(() => null)
  if (!session || session.isAnonymous) return sets
  const key = `ppr-sat-pingset:${session.userId}`
  if (localStorage.getItem(key)) return sets
  localStorage.setItem(key, '1') // 두 화면이 동시에 불러도 한 번만 만든다
  try {
    const set = await backend.savePingSet({ title: SATISFACTION_TITLE, pings: surveyToPingItems(satisfactionPreset().questions) })
    return [...sets, set]
  } catch {
    localStorage.removeItem(key)
    return sets
  }
}

/** 이 강의에 만족도 조사를 핑으로 넣는다. 핑 템플릿의 '만족도 조사' 묶음이 있으면 그걸, 없으면 주어진 문항(또는 기본)으로. */
export async function satisfactionPingItems(questions?: SurveyQuestion[]): Promise<PingSetItem[]> {
  if (questions?.length) return surveyToPingItems(questions)
  const saved = (await backend.listPingSets()).find((s) => s.title === SATISFACTION_TITLE)
  return saved?.pings.length ? saved.pings : surveyToPingItems(satisfactionPreset().questions)
}

/** 내 설문 템플릿 중 만족도 조사지(제목에 '만족도') */
export function findSatisfactionTemplate(list: SurveyTemplate[]) {
  return list.find((t) => t.title === SATISFACTION_TITLE) ?? list.find((t) => t.title.includes('만족도'))
}

/** 내 설문 템플릿 중 만족도 조사지를 찾고, 없으면 기본 문항으로 만든다. */
export async function ensureSatisfactionTemplate(): Promise<SurveyTemplate> {
  const found = findSatisfactionTemplate(await backend.listSurveyTemplates())
  if (found) return found
  return backend.saveSurveyTemplate(satisfactionPreset())
}

/** 문자 기본 문구. 링크는 꼭 들어가야 한다(서버가 확인). */
export function defaultSmsMessage(roomTitle: string, link: string, until?: string | null) {
  const due = until ? `\n(${new Date(until).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}까지)` : ''
  return `[${roomTitle}] 교육에 참여해 주셔서 감사합니다. 더 나은 교육을 위해 만족도 조사(약 1분)에 참여해 주세요.\n${link}${due}`
}

/** 문자 길이(EUC-KR 기준 바이트, 한글 2바이트). 90바이트를 넘으면 장문(LMS) */
export function smsBytes(s: string) {
  return [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0)
}

export const surveyLinkUrl = (token: string) => `${location.origin}/s/${token}`
