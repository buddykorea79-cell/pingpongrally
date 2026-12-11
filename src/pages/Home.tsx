import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowRight, ArrowUpRight, BarChart3, MessageCircle, QrCode, Sparkles } from 'lucide-react'
import { Logo } from '@/components/ui/Display'
import { GoogleIcon } from '@/components/ui/GoogleIcon'
import { CodeInput } from '@/components/rally/CodeInput'
import { isDemo } from '@/lib/backend'
import { useDocumentTitle } from '@/lib/hooks'
import { cn } from '@/lib/utils'

/*
 * 처음 화면 — 디자인 컨셉 "야간 코트(Night Court)"
 * 불 꺼진 강의실의 스크린처럼 깊은 먹색 위에, 핑(주황 공)과 퐁(남색 공)이 가는 궤적으로 오간다.
 * 장식은 선과 빛 두 가지뿐: 머리카락 굵기의 코트 격자, 공이 지나간 점선 궤적.
 * 글자는 가늘고 크게, 정보는 실제 제품 화면 조각으로 보여 준다. 테마와 관계없이 늘 어두운 화면이다.
 */

const FLOW = [
  { no: '01', name: '핑', tone: 'text-ping-400', dot: 'bg-ping-500', title: '강사가 질문을 던져요', text: '핑을 띄우면 교육생 휴대폰과 강의실 스크린이 동시에 바뀌어요.' },
  { no: '02', name: '퐁', tone: 'text-pong-300', dot: 'bg-pong-400', title: '교육생이 답을 받아쳐요', text: '글·사진·파일·링크로 답하고, 가입도 설치도 필요 없어요.' },
  { no: '03', name: '랠리', tone: 'text-reply-300', dot: 'bg-reply-400', title: '답이 대화로 이어져요', text: '서로의 퐁에 리플과 이모지 반응을 달고, 퀵폴로 즉석 투표해요.' },
]

export default function Home() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  useDocumentTitle(null)
  const go = (c = code) => c.length === 6 && nav(`/j/${c}`)

  return (
    <div className="dark relative min-h-dvh overflow-hidden bg-[#07080c] text-fg [color-scheme:dark]">
      <CourtBackdrop />

      {/* 머리글 */}
      <header className="relative z-10 mx-auto flex w-full max-w-[1200px] items-center justify-between px-5 py-5 sm:px-8">
        <Link to="/" aria-label="PingPongRally 처음 화면">
          <Logo size="lg" />
        </Link>
        <nav className="flex items-center gap-1 text-[14px]">
          <Link to="/tour" className="hidden rounded-full px-4 py-2 text-white/60 transition hover:text-white sm:block">
            둘러보기
          </Link>
          <Link to="/host" className="rounded-full px-4 py-2 text-white ring-1 ring-inset ring-white/15 transition hover:bg-white/[0.06] hover:ring-white/25">
            강의 열기
          </Link>
        </nav>
      </header>

      {/* 첫 화면 */}
      <main className="relative z-10">
        {/* 모바일: 소개 → 참여하기 → 강의 열기 순서. 넓은 화면: 왼쪽에 소개·강의 열기, 오른쪽에 참여하기 */}
        <section className="mx-auto grid w-full max-w-[1200px] gap-y-10 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)] lg:gap-x-16 lg:pb-28 lg:pt-16">
          <div className="animate-fade-up lg:col-start-1 lg:row-start-1 lg:self-end">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] py-1.5 pl-2 pr-3.5 text-[12.5px] text-white/60 ring-1 ring-inset ring-white/10">
              <span className="flex size-5 items-center justify-center rounded-full bg-ping-500/15">
                <span className="size-1.5 rounded-full bg-ping-500" />
              </span>
              강의실을 위한 실시간 질문·답 보드
            </p>
            <h1 className="mt-7 text-[52px] font-extralight leading-[1.02] tracking-[-0.055em] text-white sm:text-[84px] lg:text-[96px]">
              질문은 <span className="text-ping-500">핑</span>,
              <br />
              답변은 <span className="bg-gradient-to-r from-pong-300 to-pong-500 bg-clip-text text-transparent">퐁</span>.
            </h1>
            <p className="mt-8 max-w-[520px] text-[17px] leading-[1.75] text-white/60 sm:text-[19px]">
              강사가 던진 질문이 교육생 휴대폰으로 날아가고, 답은 다시 스크린으로 돌아와요. 강의실 전체가 한 번의 랠리가 됩니다.
            </p>
          </div>

          {/* 입장 */}
          <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
            <JoinCard code={code} setCode={setCode} go={go} />
          </div>

          {/* 강사: 강의 열기 */}
          <div className="animate-fade-up [animation-delay:200ms] lg:col-start-1 lg:row-start-2 lg:self-start">
            <p className="mb-3 text-[13px] text-white/45 lg:hidden">강사이신가요?</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <Link
                to="/host"
                className="group inline-flex h-14 w-full items-center justify-center gap-3 rounded-full bg-ping-500 pl-2 pr-6 text-[16px] font-medium text-white shadow-[0_12px_40px_-10px_rgba(255,106,61,0.75)] ring-1 ring-inset ring-white/20 transition hover:-translate-y-px hover:bg-ping-400 hover:shadow-[0_16px_48px_-10px_rgba(255,106,61,0.9)] sm:w-auto sm:justify-start"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-white">
                  <GoogleIcon className="size-[18px]" />
                </span>
                Google로 강의 열기
                <ArrowRight className="size-4 stroke-[1.8] transition group-hover:translate-x-0.5" />
              </Link>
              <Link to="/tour" className="group inline-flex h-10 items-center justify-center gap-1.5 px-2 text-[14px] text-white/50 transition hover:text-white">
                로그인 없이 둘러보기
                <ArrowRight className="size-3.5 stroke-[1.6] transition group-hover:translate-x-0.5" />
              </Link>
            </div>
            <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/40">
              <li>설치·가입 없이 참여</li>
              <li>QR 하나로 입장</li>
              <li>글과 파일은 72시간 뒤 자동 삭제</li>
            </ul>
          </div>
        </section>

        {/* 제품 미리보기 */}
        <section className="mx-auto w-full max-w-[1200px] px-5 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[12px] uppercase tracking-[0.2em] text-white/35">Live rally</p>
              <h2 className="mt-3 text-[30px] font-extralight leading-tight tracking-[-0.04em] text-white sm:text-[40px]">스크린과 휴대폰이 하나로</h2>
            </div>
            <Link to="/tour" className="group inline-flex items-center gap-1.5 text-[14px] text-white/60 transition hover:text-white">
              가상 강의로 직접 눌러 보기 <ArrowUpRight className="size-4 stroke-[1.5] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </Link>
          </div>
          <ProductPreview />
        </section>

        {/* 흐름 */}
        <section className="mx-auto w-full max-w-[1200px] px-5 py-24 sm:px-8 lg:py-32">
          <div className="grid gap-px overflow-hidden rounded-2xl bg-white/[0.07] ring-1 ring-white/[0.07] md:grid-cols-3">
            {FLOW.map((f) => (
              <div key={f.no} className="bg-[#07080c] p-7 sm:p-9">
                <p className="flex items-center gap-3 font-mono text-[12px] text-white/35">
                  {f.no}
                  <span className="h-px flex-1 bg-white/10" />
                  <span className={cn('flex items-center gap-1.5 font-sans text-[13px]', f.tone)}>
                    <span className={cn('size-1.5 rounded-full', f.dot)} />
                    {f.name}
                  </span>
                </p>
                <h3 className="mt-8 text-[22px] font-light tracking-[-0.03em] text-white">{f.title}</h3>
                <p className="mt-3 text-[14.5px] leading-relaxed text-white/50">{f.text}</p>
              </div>
            ))}
          </div>

          {/* 마무리 */}
          <div className="mt-24 flex flex-col items-center text-center">
            <h2 className="text-[34px] font-extralight leading-[1.15] tracking-[-0.045em] text-white sm:text-[52px]">
              다음 강의는
              <br />
              랠리로 시작하세요.
            </h2>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Link to="/host" className="inline-flex h-12 items-center gap-2 rounded-full bg-ping-500 px-6 text-[15px] text-white transition hover:bg-ping-600">
                강의 열기 <ArrowRight className="size-4 stroke-[1.6]" />
              </Link>
              <Link to="/tour" className="inline-flex h-12 items-center rounded-full px-6 text-[15px] text-white/75 ring-1 ring-inset ring-white/15 transition hover:text-white hover:ring-white/30">
                먼저 둘러보기
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-white/[0.06]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-3 px-5 py-6 text-[12.5px] text-white/35 sm:px-8">
          <span>© PingPongRally</span>
          <span className="flex gap-5">
            <Link to="/tour" className="hover:text-white/70">
              둘러보기
            </Link>
            <Link to="/terms" className="hover:text-white/70">
              이용약관
            </Link>
            <Link to="/privacy" className="hover:text-white/70">
              개인정보 처리방침
            </Link>
          </span>
        </div>
      </footer>
    </div>
  )
}

/** 입장 코드 카드 */
function JoinCard({ code, setCode, go }: { code: string; setCode: (v: string) => void; go: (c?: string) => unknown }) {
  return (
    <div className="animate-fade-up [animation-delay:120ms]">
      <div className="relative rounded-3xl bg-white/[0.05] p-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] ring-1 ring-inset ring-white/15 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-[22px] font-light tracking-[-0.03em] text-white">참여하기</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-white/45">스크린에 보이는 숫자 6자리를 넣어 주세요.</p>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full text-white/50 ring-1 ring-inset ring-white/10">
            <QrCode className="size-[18px] stroke-[1.4]" />
          </span>
        </div>
        <form
          className="mt-7 space-y-3"
          onSubmit={(e) => {
            e.preventDefault()
            go()
          }}
        >
          <CodeInput value={code} onChange={setCode} onComplete={(c) => go(c)} />
          <button
            type="submit"
            disabled={code.length !== 6}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white text-[15px] text-[#07080c] transition hover:bg-white/90 disabled:bg-white/10 disabled:text-white/35"
          >
            입장하기 <ArrowRight className="size-4 stroke-[1.6]" />
          </button>
        </form>
        <p className="mt-4 text-[12.5px] leading-relaxed text-white/35">휴대폰 카메라로 QR을 비추면 코드 없이 바로 열려요.</p>
        {isDemo && (
          <button onClick={() => go('777777')} className="mt-5 flex w-full items-center justify-between border-t border-white/[0.08] pt-4 text-left text-[13px] text-white/45 transition hover:text-white">
            <span>
              데모 강의 <span className="font-mono text-white/70">777777</span> 입장
            </span>
            <ArrowRight className="size-3.5 stroke-[1.6]" />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * 배경: 코트 격자(가운데가 가장 또렷하고 가장자리로 사라짐), 두 색의 옅은 빛,
 * 그리고 핑 공이 포물선을 그리며 퐁 쪽으로 넘어가는 궤적. 움직임 줄이기 설정이면 공은 멈춘다.
 */
function CourtBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 z-0" aria-hidden>
      <div
        className="absolute inset-0 opacity-[0.55]"
        style={{
          backgroundImage: 'linear-gradient(to right, rgb(255 255 255 / 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgb(255 255 255 / 0.045) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(ellipse 70% 55% at 50% 30%, #000 30%, transparent 75%)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 55% at 50% 30%, #000 30%, transparent 75%)',
        }}
      />
      <div className="absolute -right-60 -top-60 size-[900px]" style={{ background: 'radial-gradient(closest-side, rgb(255 106 61 / 0.13), transparent)' }} />
      <div className="absolute -left-80 top-[30%] size-[900px]" style={{ background: 'radial-gradient(closest-side, rgb(69 73 236 / 0.16), transparent)' }} />
      <svg className="absolute left-0 top-0 hidden h-[900px] w-full md:block" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMin slice" fill="none">
        <path id="rally-arc" d="M1270 150 C 1130 -30, 860 10, 790 330" stroke="url(#arc)" strokeWidth="1.2" strokeDasharray="1 9" strokeLinecap="round" />
        <defs>
          <linearGradient id="arc" x1="1270" y1="150" x2="790" y2="330" gradientUnits="userSpaceOnUse">
            <stop stopColor="#ff6a3d" stopOpacity="0.7" />
            <stop offset="1" stopColor="#7a8dff" stopOpacity="0.5" />
          </linearGradient>
        </defs>
        <circle cx="1270" cy="150" r="7" fill="#ff6a3d" opacity="0.9" />
        <circle cx="790" cy="330" r="4.5" fill="#7a8dff" opacity="0.8" />
        <circle r="4" fill="#ffd9c8" className="motion-reduce:hidden">
          <animateMotion dur="5.5s" repeatCount="indefinite" keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1">
            <mpath href="#rally-arc" />
          </animateMotion>
        </circle>
      </svg>
    </div>
  )
}

/** 첫 화면 아래 제품 미리보기: 발표 스크린 + 교육생 휴대폰. 실제 화면을 단순하게 옮겨 그린 정적 그림이다. */
function ProductPreview() {
  return (
    <Link to="/tour" aria-label="둘러보기 열기" className="group relative mt-10 block">
      <div className="relative overflow-hidden rounded-[22px] bg-gradient-to-b from-white/[0.09] to-white/[0.02] p-px">
        <div className="rounded-[21px] bg-[#0b0c12]">
          {/* 스크린 */}
          <div className="flex items-center gap-2 border-b border-white/[0.06] px-5 py-3">
            <span className="size-2.5 rounded-full bg-white/10" />
            <span className="size-2.5 rounded-full bg-white/10" />
            <span className="size-2.5 rounded-full bg-white/10" />
            <span className="ml-3 truncate text-[12px] text-white/35">발표 화면 · 생성형 AI로 일하는 법</span>
            <span className="ml-auto flex items-center gap-1.5 text-[12px] text-white/40">
              <span className="size-1.5 animate-pulse rounded-full bg-success" /> 14명 참여
            </span>
          </div>
          <div className="grid gap-8 p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[13px] text-ping-400">
                <span className="size-1.5 rounded-full bg-ping-500" /> 핑 2
              </p>
              <p className="mt-3 max-w-[640px] text-[24px] font-extralight leading-[1.4] tracking-[-0.03em] text-white sm:text-[32px]">AI가 만든 초안을 그대로 쓰면 안 되는 이유, 직접 겪은 사례를 나눠 주세요.</p>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                <PreviewPong color="#22A06B" nick="연두개구리" text="통계 수치를 그럴듯하게 지어내더라고요. 출처가 존재하지 않는 보고서였어요." meta={<>😮 5 · 🤔 3 <span className="text-reply-300/80">· 리플 3</span></>} />
                <PreviewPong color="#15B596" nick="민트토끼" text="내부 자료를 무심코 붙여 넣을 뻔했어요. 보안 교육이 같이 필요합니다." meta={<>👍 7 · ❤️ 2</>} />
                <PreviewPong color="#E5484D" nick="빨간여우" text="맞춤법은 완벽한데 내용이 미묘하게 틀려서 더 위험했어요." meta={<>👍 3 · 🤔 2</>} className="hidden sm:block" />
                <PreviewPong color="#5A68F8" nick="파란고래" text="없는 외부 링크를 만들어 내서 눌러 보니 404였어요." meta={<>👍 2 · 😮 2</>} className="hidden sm:block" />
              </div>
            </div>
            {/* 휴대폰 */}
            <div className="relative hidden lg:block">
              <div className="mx-auto w-[260px] rounded-[38px] bg-white/[0.06] p-2 ring-1 ring-inset ring-white/10 transition duration-500 group-hover:-translate-y-1">
                <div className="dark overflow-hidden rounded-[30px] bg-[#0d0d0f]">
                  <div className="flex justify-center pt-2.5">
                    <span className="h-1.5 w-16 rounded-full bg-white/10" />
                  </div>
                  <div className="space-y-2.5 p-3.5 pt-3">
                    <div className="rounded-2xl bg-surface p-3.5 ring-1 ring-ping-800">
                      <p className="flex items-center gap-1.5 text-[10.5px] text-ping-300">
                        <span className="size-1 rounded-full bg-ping-500" /> 지금 다루는 핑
                      </p>
                      <p className="mt-2 text-[13px] leading-snug text-white/90">AI 초안을 그대로 쓰면 안 되는 이유는?</p>
                    </div>
                    <div className="flex items-center gap-2 rounded-xl bg-surface-2 py-2 pl-3 pr-1.5 ring-1 ring-line">
                      <span className="flex-1 text-[11.5px] text-white/35">퐁 보내기…</span>
                      <span className="flex size-6 items-center justify-center rounded-lg bg-ping-500 text-white">
                        <ArrowRight className="size-3 -rotate-90 stroke-2" />
                      </span>
                    </div>
                    {[
                      ['#0EA5E9', '나', '날짜를 작년 기준으로 써서 결재 직전에 발견했어요.'],
                      ['#FF6A3D', '검은표범', '우리 기관 말투와 달라서 다시 고쳐 썼어요.'],
                    ].map(([c, n, t]) => (
                      <div key={n} className="rounded-xl bg-surface p-3 ring-1 ring-line">
                        <p className="flex items-center gap-1.5 text-[10.5px] text-white/50">
                          <span className="size-3.5 rounded-full" style={{ background: c }} /> {n}
                        </p>
                        <p className="mt-1.5 text-[11.5px] leading-snug text-white/80">{t}</p>
                        <p className="mt-2 flex items-center gap-2 text-[10px] text-white/35">
                          <MessageCircle className="size-3" /> 리플
                        </p>
                      </div>
                    ))}
                    <div className="rounded-xl bg-surface p-3 ring-1 ring-line">
                      <p className="flex items-center gap-1.5 text-[10.5px] text-poll-300">
                        <BarChart3 className="size-3" /> 퀵폴 1
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {[
                          ['주 2~3회', 36],
                          ['한 달에 몇 번', 28],
                        ].map(([l, w]) => (
                          <div key={l} className="relative h-6 overflow-hidden rounded-lg bg-white/[0.05]">
                            <div className="absolute inset-y-0 left-0 rounded-lg bg-poll-700/70" style={{ width: `${(w as number) * 2}%` }} />
                            <span className="relative flex h-full items-center justify-between px-2 text-[10.5px] text-white/80">
                              {l}
                              <span>{w}%</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <span className="absolute bottom-5 right-5 inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-2 text-[13px] text-[#07080c] opacity-0 shadow-lg transition group-hover:opacity-100">
        <Sparkles className="size-3.5 stroke-[1.6]" /> 직접 눌러 보기
      </span>
    </Link>
  )
}

function PreviewPong({ color, nick, text, meta, className }: { color: string; nick: string; text: string; meta: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-xl bg-white/[0.04] p-4 ring-1 ring-inset ring-white/[0.07]', className)}>
      <p className="flex items-center gap-2 text-[12.5px] text-white/50">
        <span className="size-2 rounded-full" style={{ background: color }} />
        {nick}
      </p>
      <p className="mt-2 text-[15px] leading-relaxed text-white/85">{text}</p>
      <p className="mt-3 text-[12px] text-white/40">{meta}</p>
    </div>
  )
}
