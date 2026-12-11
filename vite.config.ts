import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import postcss, { type AtRule, type Root } from 'postcss'
import { fileURLToPath, URL } from 'node:url'

/**
 * 오래된 휴대폰 브라우저까지 열리게 맞추는 기준.
 * (안드로이드 크롬·웹뷰 87+, 삼성 인터넷 14+, 아이폰 사파리 14+)
 * es2022 로 내보내면 클래스 필드 같은 문법에서 구형 브라우저가 스크립트를 통째로 못 읽어 빈 화면이 된다.
 */
const TARGETS = ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14', 'ios14']

/**
 * Tailwind 4 는 모든 스타일을 @layer 안에 넣는다. @layer 를 모르는 브라우저(크롬 98 이하, 사파리 15.3 이하,
 * 삼성 인터넷 17 이하)는 그 안의 규칙을 전부 버려 화면이 깨진다.
 * 우리 CSS 는 레이어가 선언 순서대로(properties → theme → base → components → utilities) 한 번씩만 나오므로,
 * 겉의 @layer 만 벗기면 최신 브라우저에서도 우선순위가 그대로다. 순서가 어긋나면 빌드를 멈춰 알린다.
 */
function unwrapCascadeLayers(): Plugin {
  const flatten = (root: Root, file: string) => {
    let order: string[] = []
    let seen = -1
    root.walkAtRules('layer', (rule: AtRule) => {
      if (!rule.nodes) {
        // '@layer a, b, c;' 순서 선언
        if (!order.length) order = rule.params.split(',').map((s) => s.trim())
        rule.remove()
        return
      }
      if (rule.parent?.type !== 'root') throw new Error(`[unwrap-layers] ${file}: 중첩된 @layer ${rule.params} 는 벗길 수 없어요`)
      const name = rule.params.trim()
      if (!order.includes(name)) order.push(name)
      const idx = order.indexOf(name)
      if (idx < seen) throw new Error(`[unwrap-layers] ${file}: @layer ${name} 가 순서(${order.join(' → ')})보다 늦게 나와 벗길 수 없어요`)
      seen = idx
      rule.replaceWith(rule.nodes)
    })
  }
  return {
    name: 'ppr:unwrap-cascade-layers',
    apply: 'build',
    enforce: 'post',
    generateBundle(_opts, bundle) {
      for (const [file, asset] of Object.entries(bundle)) {
        if (asset.type !== 'asset' || !file.endsWith('.css')) continue
        const root = postcss.parse(String(asset.source))
        if (!root.some((n) => n.type === 'atrule' && n.name === 'layer')) continue
        // 레이어보다 앞에 있는 레이어 밖 규칙은 원래 레이어 규칙을 이겼는데, 벗기면 뒤의 레이어 규칙에 질 수 있다 → 막는다.
        // (뒤에 있는 규칙은 벗긴 뒤에도 뒤에 남아 그대로 이긴다.)
        let layered = false
        root.each((node) => {
          if (node.type === 'atrule' && node.name === 'layer' && node.nodes) layered = true
          if (!layered && (node.type === 'rule' || (node.type === 'atrule' && ['media', 'supports'].includes(node.name))))
            throw new Error(`[unwrap-layers] ${file}: 레이어 밖 규칙이 레이어 앞에 있어요: ${String(node).slice(0, 80)}`)
        })
        flatten(root, file)
        asset.source = root.toString()
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), unwrapCascadeLayers()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173, host: true },
  build: {
    target: TARGETS,
    cssTarget: TARGETS,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // 자주 바뀌지 않는 라이브러리는 따로 묶어 캐시가 오래 가게 한다.
        manualChunks(id) {
          if (/node_modules[\/](react|react-dom|scheduler|react-router)[\/]/.test(id)) return 'react'
          if (/node_modules[\/]@supabase[\/]/.test(id)) return 'supabase'
          return undefined
        },
      },
    },
  },
})
