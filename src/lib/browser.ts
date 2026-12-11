/**
 * 브라우저 호환 도우미.
 * 카카오톡·네이버·인스타그램 같은 앱 안의 브라우저(인앱 브라우저)는 저장소·봇 확인(Turnstile)이 막히는 일이 잦아
 * 입장이 안 될 때 '다른 브라우저로 열기'를 안내한다.
 */

export type InApp = 'kakaotalk' | 'line' | 'naverworks' | 'naver' | 'instagram' | 'facebook' | 'band' | 'daum' | 'everytime' | 'other'

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''

export const isAndroid = /Android/i.test(ua)
export const isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document)

/** 지금 앱 안의 브라우저에서 열려 있으면 그 앱, 아니면 null */
export function detectInApp(agent = ua): InApp | null {
  if (/KAKAOTALK/i.test(agent)) return 'kakaotalk'
  if (/\bLine\//i.test(agent)) return 'line'
  if (/NAVERWORKS|NaverWorks|WorksMobile|\bworks\//i.test(agent)) return 'naverworks'
  if (/NAVER\(inapp|\bNAVER\b/i.test(agent)) return 'naver'
  if (/Instagram/i.test(agent)) return 'instagram'
  if (/FBAN|FBAV|FB_IAB/i.test(agent)) return 'facebook'
  if (/BAND\//i.test(agent)) return 'band'
  if (/DaumApps/i.test(agent)) return 'daum'
  if (/everytimeApp/i.test(agent)) return 'everytime'
  // 안드로이드 WebView(앱 안 화면) 표시. 삼성 인터넷·크롬은 'wv' 가 없다.
  if (isAndroid && /; wv\)/.test(agent)) return 'other'
  // 아이폰 앱 안 화면(WKWebView)은 'Safari/' 표시가 없다. 사파리·크롬(CriOS)·파이어폭스(FxiOS)·엣지·웨일은 있다.
  if (isIOS && !/Safari\//.test(agent)) return 'other'
  return null
}

export const inApp = detectInApp()

const APP_NAME: Record<InApp, string> = {
  kakaotalk: '카카오톡',
  line: '라인',
  naverworks: '네이버웍스',
  naver: '네이버 앱',
  instagram: '인스타그램',
  facebook: '페이스북',
  band: '밴드',
  daum: '다음 앱',
  everytime: '에브리타임',
  other: '앱',
}

export function inAppName(app: InApp | null = inApp): string {
  return app ? APP_NAME[app] : ''
}

/** 이 앱에서 '다른 브라우저로 열기'를 바로 할 수 있는지(못 하면 메뉴 안내를 보여 준다) */
export function canOpenExternal(app: InApp | null = inApp): boolean {
  return app === 'kakaotalk' || app === 'line' || !!app
}

/** 지금 주소를 기본 브라우저로 연다. 열기를 시도했으면 true */
export function openExternal(url = typeof location !== 'undefined' ? location.href : ''): boolean {
  if (!url) return false
  if (inApp === 'kakaotalk') {
    location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`
    return true
  }
  if (inApp === 'line') {
    const u = new URL(url)
    u.searchParams.set('openExternalBrowser', '1')
    location.href = u.toString()
    return true
  }
  if (isIOS && inApp && /^https?:/.test(url)) {
    // iOS 17 이상: 'x-safari-https://…' 로 사파리를 바로 연다(앱이 막으면 아무 일도 없어 메뉴 안내를 함께 보여 준다).
    location.href = `x-safari-${url}`
    return true
  }
  if (isAndroid && inApp) {
    // 안드로이드: 크롬(없으면 기본 브라우저)으로 넘긴다.
    const u = new URL(url)
    const fallback = encodeURIComponent(url)
    location.href = `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${fallback};end`
    return true
  }
  return false
}

/** 앱 메뉴에서 직접 여는 방법 안내(아이폰 등 바로 못 여는 경우) */
export function openExternalHint(app: InApp | null = inApp): string {
  if (isIOS) return `${inAppName(app)} 오른쪽 아래(또는 위)의 ··· 메뉴에서 'Safari로 열기'를 눌러 주세요.`
  return `${inAppName(app)} 오른쪽 위 ⋮ 메뉴에서 '다른 브라우저로 열기'를 눌러 주세요.`
}

/** 오래된 브라우저(사파리 13 이하 등)는 MediaQueryList.addEventListener 가 없다. */
export function onMediaChange(m: MediaQueryList, fn: () => void): () => void {
  if (typeof m.addEventListener === 'function') {
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }
  m.addListener(fn)
  return () => m.removeListener(fn)
}
