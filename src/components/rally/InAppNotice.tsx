import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { canOpenExternal, inApp, inAppName, isIOS, openExternal, openExternalHint } from '@/lib/browser'
import { cn } from '@/lib/utils'

/**
 * 카카오톡 등 앱 안의 브라우저에서 열었을 때 '다른 브라우저로 열기'를 안내한다.
 * 인앱 브라우저가 아니면 아무것도 그리지 않는다.
 */
export function InAppNotice({ className, prominent }: { className?: string; prominent?: boolean }) {
  const [copied, setCopied] = useState(false)
  if (!inApp) return null
  const direct = canOpenExternal()

  async function copy() {
    try {
      await navigator.clipboard.writeText(location.href)
      setCopied(true)
    } catch {
      window.prompt('주소를 길게 눌러 복사해 주세요', location.href)
    }
  }

  return (
    <div className={cn('rounded-xl bg-surface-2 px-4 py-3.5 text-[13.5px] leading-relaxed text-fg-2 ring-1 ring-inset ring-line', className)}>
      <p className={cn(prominent && 'font-medium text-fg')}>
        {inAppName()} 안에서 열었어요. 입장이 잘 안 되면 크롬·사파리 같은 브라우저로 열어 주세요.
      </p>
      {(!direct || isIOS) && (
        <p className="mt-1 text-[12.5px] text-fg-3">
          {isIOS && direct ? '버튼을 눌러도 안 열리면 ' : ''}
          {openExternalHint()}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {direct && (
          <Button size="sm" variant={prominent ? 'primary' : 'secondary'} icon={<ExternalLink className="size-3.5 stroke-[1.6]" />} onClick={() => openExternal()}>
            {isIOS ? 'Safari로 열기' : '다른 브라우저로 열기'}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void copy()}>
          {copied ? '주소를 복사했어요' : '주소 복사'}
        </Button>
      </div>
    </div>
  )
}
