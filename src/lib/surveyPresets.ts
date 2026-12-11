import { backend } from './backend'
import type { SurveyQuestion, SurveyTemplate } from './types'

/**
 * 기본 교육 만족도 조사지. 어느 교육에나 쓸 수 있는 일반 문항으로 시작하고,
 * 강사가 설문 편집기에서 문항을 고치거나 더하고 뺄 수 있다.
 */
export const SATISFACTION_TITLE = '교육 만족도 조사'

const agree = { min: 1, max: 5, minLabel: '전혀 그렇지 않다', maxLabel: '매우 그렇다' }

export function satisfactionPreset(): Pick<SurveyTemplate, 'title' | 'description' | 'questions'> {
  const questions: SurveyQuestion[] = [
    { id: 'sat_overall', type: 'scale', title: '이번 교육에 전반적으로 얼마나 만족하셨나요?', required: true, scale: { min: 1, max: 5, minLabel: '매우 불만족', maxLabel: '매우 만족' } },
    { id: 'sat_goal', type: 'scale', title: '교육 목표와 내용이 처음 안내와 잘 맞았나요?', required: true, scale: agree },
    { id: 'sat_useful', type: 'scale', title: '배운 내용이 업무나 생활에 도움이 될 것 같나요?', required: true, scale: agree },
    { id: 'sat_instructor', type: 'scale', title: '강사의 설명과 진행이 이해하기 쉬웠나요?', required: true, scale: agree },
    { id: 'sat_material', type: 'scale', title: '교육 자료와 실습이 충분하고 알찼나요?', required: true, scale: agree },
    { id: 'sat_time', type: 'single', title: '교육 시간(분량)은 어땠나요?', required: true, options: ['너무 짧았다', '조금 짧았다', '적당했다', '조금 길었다', '너무 길었다'], allowOther: false },
    { id: 'sat_env', type: 'scale', title: '교육 장소·장비·운영(안내, 시간 지키기 등)에 만족하셨나요?', required: false, scale: { min: 1, max: 5, minLabel: '매우 불만족', maxLabel: '매우 만족' } },
    { id: 'sat_recommend', type: 'scale', title: '이 교육을 주변 동료에게 추천하고 싶나요?', required: true, scale: agree },
    { id: 'sat_good', type: 'long', title: '가장 좋았던 점은 무엇인가요?', required: false, maxLength: 1000 },
    { id: 'sat_improve', type: 'long', title: '아쉬웠던 점이나 바라는 점을 자유롭게 적어 주세요.', required: false, maxLength: 1000 },
    { id: 'sat_next', type: 'short', title: '앞으로 듣고 싶은 교육 주제가 있다면 적어 주세요.', required: false, maxLength: 100 },
  ]
  return {
    title: SATISFACTION_TITLE,
    description: '교육에 참여해 주셔서 감사합니다. 더 나은 교육을 위해 솔직한 의견을 남겨 주세요. 약 2분 걸리고, 응답은 익명으로 집계됩니다.',
    questions,
  }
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
  return `[${roomTitle}] 교육에 참여해 주셔서 감사합니다. 더 나은 교육을 위해 만족도 조사(약 2분)에 참여해 주세요.\n${link}${due}`
}

/** 문자 길이(EUC-KR 기준 바이트, 한글 2바이트). 90바이트를 넘으면 장문(LMS) */
export function smsBytes(s: string) {
  return [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0)
}

export const surveyLinkUrl = (token: string) => `${location.origin}/s/${token}`
