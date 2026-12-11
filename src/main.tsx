import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

declare global {
  interface Window {
    __pprBooted?: boolean
    __pprBootFail?: () => void
  }
}

// index.html 의 '화면이 열리지 않나요?' 안내는 앱이 뜨면 더 이상 필요 없다.
window.__pprBooted = true
// 느린 망에서 안내가 먼저 떴더라도 앱이 뜨면 걷어 낸다.
const bootFail = document.getElementById('boot-fail')
if (bootFail) bootFail.hidden = true

createRoot(document.getElementById('root')!, {
  // 화면 전체가 오류로 내려가면 빈 화면 대신 안내를 보여 준다.
  onUncaughtError(error) {
    console.error(error)
    window.__pprBooted = false
    setTimeout(() => window.__pprBootFail?.(), 0)
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
