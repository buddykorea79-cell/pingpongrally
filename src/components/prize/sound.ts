// 효과음은 파일 없이 Web Audio로 합성한다.
let ctx: AudioContext | null = null
let enabled = true

export function setSoundEnabled(v: boolean) {
  enabled = v
  if (!v) stopAll()
}

function ac(): AudioContext | null {
  if (!enabled) return null
  try {
    ctx ||= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

const live = new Set<AudioScheduledSourceNode>()
function track(n: AudioScheduledSourceNode) {
  live.add(n)
  n.onended = () => live.delete(n)
}
export function stopAll() {
  for (const n of live) {
    try {
      n.stop()
    } catch {
      /* 이미 멈춤 */
    }
  }
  live.clear()
}

function tone(freq: number, start: number, dur: number, vol = 0.15, type: OscillatorType = 'sine') {
  const c = ac()
  if (!c) return
  const o = c.createOscillator()
  const g = c.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, start)
  g.gain.setValueAtTime(0, start)
  g.gain.linearRampToValueAtTime(vol, start + 0.015)
  g.gain.exponentialRampToValueAtTime(0.0008, start + dur)
  o.connect(g).connect(c.destination)
  o.start(start)
  o.stop(start + dur + 0.05)
  track(o)
}

let noiseBuf: AudioBuffer | null = null
function noise(start: number, dur: number, vol: number, hp = 1200) {
  const c = ac()
  if (!c) return
  if (!noiseBuf) {
    noiseBuf = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const s = c.createBufferSource()
  const f = c.createBiquadFilter()
  const g = c.createGain()
  s.buffer = noiseBuf
  f.type = 'highpass'
  f.frequency.value = hp
  g.gain.setValueAtTime(vol, start)
  g.gain.exponentialRampToValueAtTime(0.001, start + dur)
  s.connect(f).connect(g).connect(c.destination)
  s.start(start)
  s.stop(start + dur + 0.02)
  track(s)
}

/** 점점 빨라지고 커지는 스네어 드럼롤 */
export function drumroll(seconds: number) {
  const c = ac()
  if (!c) return
  let t = c.currentTime
  const end = t + seconds
  while (t < end) {
    const p = 1 - (end - t) / seconds
    noise(t, 0.07, 0.05 + p * 0.12)
    t += 0.075 - p * 0.04
  }
}

export function tick() {
  const c = ac()
  if (c) tone(1600, c.currentTime, 0.04, 0.04, 'square')
}
export function pop() {
  const c = ac()
  if (!c) return
  const t = c.currentTime
  tone(660, t, 0.12, 0.14, 'triangle')
  tone(990, t + 0.06, 0.2, 0.12, 'triangle')
}
export function thud() {
  const c = ac()
  if (!c) return
  const t = c.currentTime
  tone(110, t, 0.35, 0.25, 'sine')
  noise(t, 0.12, 0.08, 300)
}
export function whoosh() {
  const c = ac()
  if (!c) return
  noise(c.currentTime, 0.35, 0.06, 2500)
}
export function fanfare() {
  const c = ac()
  if (!c) return
  const t = c.currentTime
  ;[523.25, 659.25, 783.99].forEach((f, i) => tone(f, t + i * 0.12, 0.3, 0.13, 'triangle'))
  ;[523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(f, t + 0.42, 1.2, 0.1, 'triangle'))
  noise(t + 0.42, 0.5, 0.05, 4000)
}
