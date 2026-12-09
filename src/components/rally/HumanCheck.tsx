import { useEffect, useRef, useState } from 'react'
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile'
import { backend } from '@/lib/backend'
import { Button } from '@/components/ui/Button'

export const TURNSTILE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || undefined

/** 이 시간 안에 봇 확인이 끝나지 않으면(상자를 눌러야 하는 경우 제외) 토큰 없이 한 번 들어가 본다. */
const FALLBACK_MS = 12_000

/**
 * 교육생 익명 입장 전 자동 입력 방지(Cloudflare Turnstile).
 *
 * 교육장 와이파이·기관망·카카오톡 인앱 브라우저에서는 Cloudflare 확인 스크립트가 막히거나
 * 끝없이 돌기도 한다. 그때 '입장 준비 중'에 멈춰 있지 않도록
 *  - 일시적인 오류는 위젯이 스스로 다시 시도하게 두고,
 *  - 지원하지 않는 브라우저·시간 초과·스크립트 로드 실패·12초 무응답이면 토큰 없이 한 번 입장을 시도한다
 *    (Supabase 에서 CAPTCHA 를 껐다면 그대로 들어가고, 켜져 있으면 안내와 함께 [다시 시도]가 뜬다).
 * onDone 은 한 번만 불린다.
 */
export function HumanCheck({ onDone, onInteractive }: { onDone: (token?: string) => void; onInteractive?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<TurnstileInstance | undefined>(undefined)
  const done = useRef(false)
  const interactive = useRef(false)
  const errors = useRef(0)
  const [needsClick, setNeedsClick] = useState(false)
  const [slow, setSlow] = useState(false)

  const finish = (token?: string) => {
    if (done.current) return
    done.current = true
    onDone(token)
  }

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (done.current) return
      if (interactive.current) {
        setSlow(true)
        return
      }
      finish()
    }, FALLBACK_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div ref={box} className="flex flex-col items-center gap-3">
      {needsClick && <p className="text-center text-[15px] font-medium text-fg">아래 상자를 눌러 사람인지 확인해 주세요</p>}
      <Turnstile
        ref={ref}
        siteKey={TURNSTILE_KEY!}
        options={{ appearance: 'interaction-only', size: 'flexible', language: 'ko', retry: 'auto', refreshExpired: 'auto' }}
        scriptOptions={{ onError: () => finish() }}
        onSuccess={(t) => finish(t)}
        onError={() => {
          // 대부분은 위젯이 알아서 다시 시도한다. 세 번 넘게 실패하면 토큰 없이 시도.
          errors.current += 1
          if (errors.current >= 3) finish()
        }}
        onUnsupported={() => finish()}
        onTimeout={() => {
          // 상자를 누르지 않아 만료됨 → 새로 띄운다.
          ref.current?.reset()
        }}
        onBeforeInteractive={() => {
          interactive.current = true
          setNeedsClick(true)
          onInteractive?.()
          // 휴대폰에서 확인 상자가 화면 아래에 숨어 있지 않게
          window.setTimeout(() => box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
        }}
      />
      {needsClick && <p className="text-center text-[12.5px] text-fg-3">한 번만 확인하면 바로 입장돼요.</p>}
      {slow && (
        <Button variant="ghost" size="sm" onClick={() => finish()}>
          확인 없이 입장 시도
        </Button>
      )}
    </div>
  )
}

/** 지금 세션이 서버에서 거절당하는 오류인지(지워진 익명 계정, 만료된 토큰 등) */
export function isStaleSessionError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  return /jwt|sub claim|refresh token|not_authenticated|invalid claim|PGRST30/i.test(msg)
}

/** 망가진 익명 세션을 지운다(강사 세션은 건드리지 않는다). 지웠으면 true */
export async function dropStaleAnonSession(): Promise<boolean> {
  const s = await backend.getSession().catch(() => null)
  if (s && !s.isAnonymous) return false
  await backend.signOut().catch(() => {})
  return true
}
