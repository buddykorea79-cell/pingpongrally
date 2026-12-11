// 경품 추첨 공통 로직: 난수·가리기·대상자 계산. 당첨자는 추첨 버튼을 누르는 순간 crypto 난수로 확정되고,
// 연출은 그 결과를 보여 주기만 한다.
import type { DrawMethod, Participant, PrizeDraw, PrizeWinner } from './types'

/** 0 이상 max 미만의 편향 없는 정수 (crypto 난수) */
export function secureRandomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0) throw new Error('max must be a positive integer')
  const limit = Math.floor(0x100000000 / max) * max
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf)
  while (buf[0] >= limit)
  return buf[0] % max
}

/** 풀에서 n명을 중복 없이 뽑는다 (부분 Fisher–Yates). 반환 순서 = 당첨 순번. */
export function pickWinners<T>(pool: readonly T[], n: number): T[] {
  if (n > pool.length) throw new Error(`당첨 인원(${n})이 대상자 수(${pool.length})보다 많아요.`)
  const a = [...pool]
  const out: T[] = []
  for (let i = a.length - 1; i > a.length - 1 - n; i--) {
    const j = secureRandomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
    out.push(a[i])
  }
  return out
}

/** 연출용 섞기 */
export function shuffled<T>(arr: readonly T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = secureRandomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** 홍길동 → 홍*동, 김수 → 김*, 남궁민수 → 남**수 */
export function maskName(name: string): string {
  const chars = [...name.trim().replace(/\s+/g, ' ')]
  if (chars.length <= 1) return chars.join('')
  if (chars.length === 2) return chars[0] + '*'
  return chars[0] + '*'.repeat(chars.length - 2) + chars[chars.length - 1]
}

/** 휴대폰 번호 뒷 4자리 = 추첨번호 */
export function phoneLast4(phone: string): string {
  return String(phone ?? '').replace(/\D/g, '').slice(-4).padStart(4, '0')
}

/** 무대에 쓰는 참가자 정보(가린 이름과 추첨번호만) */
export interface DrawPerson {
  id: string
  nameMasked: string
  last4: string
}

export interface DrawWinner {
  participantId: string
  order: number
  nameMasked: string
  last4: string
}

/**
 * 추첨 대상자 = 이 강의에 참석자 등록한 사람. 따로 응모를 받지 않는다.
 * 휴대폰 번호(숫자만)가 있으면 뒷 4자리가 추첨번호, 없으면 등록 순번(0001…)을 추첨번호로 쓴다.
 */
export interface DrawEntry {
  id: string
  org: string
  dept: string
  name: string
  /** 숫자만. 휴대폰을 받지 않은 강의면 빈 문자열 */
  phone: string
  last4: string
  created_at: string
}

export function participantsToEntries(ps: readonly Participant[]): DrawEntry[] {
  return [...ps]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((p, i) => {
      const phone = String(p.phone ?? '').replace(/\D/g, '')
      return {
        id: p.id,
        org: p.org,
        dept: p.dept,
        name: p.name,
        phone,
        last4: phone.length >= 4 ? phoneLast4(phone) : String(i + 1).padStart(4, '0'),
        created_at: p.created_at,
      }
    })
}

export const toPerson = (e: DrawEntry): DrawPerson => ({ id: e.id, nameMasked: maskName(e.name), last4: e.last4 })
export const toDrawWinner = (w: PrizeWinner): DrawWinner => ({ participantId: w.entry_id, order: w.order, nameMasked: w.name_masked, last4: w.last4 })

export function toWinner(p: DrawPerson, order: number, replacementFor?: number): PrizeWinner {
  return { entry_id: p.id, order, name_masked: p.nameMasked, last4: p.last4, status: 'won', replacement_for: replacementFor ?? null }
}

/** 이 차수에서 뽑을 수 있는 사람들. currentId 차수의 당첨·취소자는 늘 빼고, excludePrev 면 다른 차수 것도 뺀다. */
export function eligiblePool<T extends { id: string }>(people: T[], draws: PrizeDraw[], excludePrev: boolean, currentId?: string): T[] {
  const blocked = new Set<string>()
  for (const d of draws) {
    if (d.id === currentId || excludePrev) d.winners.forEach((w) => blocked.add(w.entry_id))
  }
  return people.filter((p) => !blocked.has(p.id))
}

/** 로또 볼 추첨기로 뽑을 수 있는 최대 인원 (명단이 스크롤 없이 한 화면에 들어오는 수) */
export const LOTTO_MAX = 10

export function recommendMethod(count: number): DrawMethod {
  if (count <= LOTTO_MAX) return 'lotto'
  if (count <= 60) return 'cards'
  return 'survival'
}

export const METHODS: { id: DrawMethod; name: string; fit: string; desc: string }[] = [
  { id: 'lotto', name: '로또 볼 추첨기', fit: `최대 ${LOTTO_MAX}명`, desc: '공이 유리 통 안에서 섞이다가 하나씩 튀어나와요. 오른쪽 명단에 당첨자가 한 줄씩 쌓여요.' },
  { id: 'cards', name: '카드 뒤집기', fit: '10~60명', desc: '카드가 날아와 한 번 섞이고, 한 장씩 뒤집어 이름과 추첨번호를 공개해요.' },
  { id: 'survival', name: '서바이벌', fit: '수십~수백 명', desc: '참석자 전원이 번호순으로 깔리고 3단계에 걸쳐 탈락자가 꺼져요.' },
]
