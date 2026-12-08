/**
 * ミツカル（仮称）— 就活生向け 業界マッチング
 *
 * ファイル構成
 *   api.ts  … サーバー（backend/：Python・FastAPI）との通信と型
 *   ui.tsx  … 共通のUI部品
 *   App.tsx … 画面（6画面）と状態管理（このファイル）
 *
 * マッチングは「業界」単位（EDINETから集計した6業界）。軸は安定性・成長性の2つだけ。
 * 業界の数字はサーバーがDB（Neon PostgreSQL）から取得する（つながらないときは保存済みの控え）。
 * データの保存・相性スコアの計算はすべてサーバー側で行う。
 * 画面側は、表示とすばやい反応（スライダーなど）のための一時的な状態だけを持つ。
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight, Building2, CalendarClock, ChevronRight, Compass, Database, FastForward, House, Info, Lock, RefreshCw, RotateCcw, Settings,
  ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload, WifiOff, X, ChevronLeft, ThumbsUp, TriangleAlert, Users, ChartNoAxesColumn,
} from 'lucide-react'
import {
  api, ApiError,
  type Axes, type AxisKey, type DataMode, type FeatureId, type HomeItem, type IndustryDetail as IndustryDetailData, type IndustryList, type Me, type Meta,
} from './api'
import {
  AppHeader, Btn, Card, ErrorState, Sheet, Sidebar, Skeleton, Tag, TermContext, Term, GLOSSARY, type NavItem, type TermKey,
} from './ui'
import { Check, ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react'
import { fmtMetric, TrendChart, ValueMap } from './charts'
import { AskAI } from './ask'

// =====================================================================
// 定数
// =====================================================================
type Screen = 'welcome' | 'quiz' | 'result' | 'home' | 'list' | 'detail' | 'settings'

const SCREEN_TITLE: Record<Screen, string> = {
  welcome: '', quiz: '', result: '診断結果', home: 'ホーム', list: '合いそうな業界', detail: '業界紹介', settings: '設定',
}
const HOME_FEATURES: Record<FeatureId, { label: string; desc: string; icon: ReactNode }> = {
  match: { label: '合う業界を見る', desc: '診断結果に近い順に6業界を一覧', icon: <Building2 size={22} strokeWidth={1.75} /> },
  retake: { label: '診断をやり直す', desc: '8問・約1分', icon: <RotateCcw size={22} strokeWidth={1.75} /> },
}
const SOURCE = '出典: 金融庁 EDINET'

/** 出典の表示（データを出す画面すべてに入れる）。DBにつながっていないときは、その旨も出す */
function SourceNote({ mode, className = '' }: { mode?: DataMode; className?: string }) {
  return (
    <p className={`text-xs text-navy-500 ${className}`}>
      {SOURCE}
      {mode === 'snapshot' && '（保存済みのデータを表示しています）'}
      {mode === 'provisional' && '（概算値を表示しています。DBにつながると本来の数字に切り替わります）'}
    </p>
  )
}

// ---- はじめの画面 -------------------------------------------------------
function WelcomeScreen({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="flex-1 flex flex-col px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-16 lg:pt-20 bg-gradient-to-b from-blue-50/70 via-white to-white">
      <div className="flex-1 flex flex-col w-full max-w-md mx-auto">
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <div className="size-16 rounded-2xl bg-navy-800 text-white flex items-center justify-center mb-6 shadow-lg shadow-navy-800/20"><Compass size={34} strokeWidth={1.75} /></div>
        <p className="text-sm font-bold text-blue-700 tracking-widest">MITSUKARU</p>
        <h1 className="text-4xl font-bold text-navy-900 mt-1">ミツカル</h1>
        <p className="text-xl font-bold text-navy-800 mt-4 leading-relaxed">自分に合う業界を、<br />根拠つきで。</p>
        <ul className="mt-8 sm:mt-10 space-y-3 text-left w-full max-w-xs">
          {([
            [<SlidersHorizontal key="i" size={20} />, '8問の価値観診断（約1分）'],
            [<Building2 key="i" size={20} />, 'IT・ゲーム・エンタメなど6つの業界から選べる'],
            [<ShieldCheck key="i" size={20} />, '金融庁 EDINETの公開データをもとに集計'],
          ] as [ReactNode, string][]).map(([icon, text], i) => (
            <li key={i} className="flex items-center gap-3 text-navy-700">
              <span className="size-9 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">{icon}</span>
              <span className="font-bold">{text}</span>
            </li>
          ))}
        </ul>
      </div>
      <Btn onClick={onStart} className="w-full text-lg min-h-14 mt-8">1分で診断をはじめる<ArrowRight size={20} /></Btn>
      <Btn variant="ghost" onClick={onSkip} className="w-full mt-1"><FastForward size={18} />診断をスキップして業界を見る</Btn>
      <p className="mt-2 text-xs text-navy-500 text-center flex items-center justify-center gap-1">
        <Lock size={12} />入力した内容はあなただけが見られます。いつでも削除できます
      </p>
      </div>
    </div>
  )
}

// ---- 価値観診断 ---------------------------------------------------------
function QuizScreen(props: {
  meta: Meta; index: number; answers: (number | null)[]
  onAnswer: (i: number, v: number) => void; onBack: () => void; onImport: () => void; onSkip: () => void
}) {
  const { meta, index, answers, onAnswer, onBack } = props
  const total = meta.questions.length
  const isPrefs = index >= total
  const step = Math.min(index + 1, total)
  const [flash, setFlash] = useState<number | null>(null)

  const choose = (v: number) => {
    if (flash !== null) return // 連打で2問分進まないように
    setFlash(v)
    setTimeout(() => { setFlash(null); onAnswer(index, v) }, 220)
  }

  // キーボードの1〜5で回答（入力欄やダイアログの中では反応しない）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if ((e.target as HTMLElement).closest('input, textarea, [role=dialog]')) return
      if (!isPrefs && /^[1-5]$/.test(e.key)) choose(Number(e.key))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex-1 flex flex-col w-full max-w-xl mx-auto px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4 lg:justify-center lg:py-12">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="size-11 -ml-2 inline-flex items-center justify-center rounded-full hover:bg-navy-50" aria-label="戻る"><ChevronLeft size={24} /></button>
        <div className="flex-1 h-2 bg-navy-100 rounded-full overflow-hidden" role="progressbar" aria-label="診断の進み具合" aria-valuetext={isPrefs ? 'すべて回答済み' : `${index}/${total}問`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={isPrefs ? total : index}>
          <div className="h-full bg-blue-600 rounded-full transition-all duration-300" style={{ width: `${((isPrefs ? total : index) / total) * 100}%` }} />
        </div>
        <span className="text-sm font-bold text-navy-700 w-12 text-right tabular-nums">{isPrefs ? '最後' : `${step}/${total}`}</span>
      </div>

      {!isPrefs ? (
        <>
          <div className="pt-8 lg:pt-8">
            <p className="text-sm font-bold text-blue-700" aria-live="polite">質問 {step} / {total}</p>
            <h2 className="mt-2 text-2xl font-bold leading-snug text-navy-900">{meta.questions[index].text}</h2>
          </div>
          {/* スマホ：余白で回答ボタンを画面下部（親指の届く範囲）に押し下げる */}
          <div className="flex-1 min-h-8 lg:flex-none lg:min-h-0 lg:h-8" />
          <div className="space-y-2.5" role="radiogroup" aria-label={meta.questions[index].text}>
            {meta.scale.map((label, i) => {
              const v = i + 1
              const selected = flash === v || (flash === null && answers[index] === v)
              return (
                <button key={v} type="button" role="radio" aria-checked={selected} tabIndex={selected || (answers[index] == null && flash === null && v === 1) ? 0 : -1} onClick={() => choose(v)}
                  onKeyDown={(e) => {
                    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
                    if (!d) return
                    e.preventDefault()
                    const g = e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[role=radio]')
                    g[(i + d + g.length) % g.length].focus()
                  }}
                  className={`w-full min-h-13 px-4 rounded-xl border text-left font-bold flex items-center gap-3 transition active:scale-[0.99] ${selected ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-navy-300 text-navy-800 hover:bg-navy-50'}`}>
                  <span className={`size-6 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-white' : 'border-navy-400'}`}>
                    {selected && <span className="size-2.5 rounded-full bg-white" />}
                  </span>
                  <span className="flex-1">{label}</span>
                  <kbd className={`hidden lg:inline-flex size-6 items-center justify-center rounded border text-xs font-sans ${selected ? 'border-white/60' : 'border-navy-200 text-navy-500'}`}>{v}</kbd>
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex items-center justify-between min-h-11">
            {index > 0 ? (
              <button type="button" onClick={onBack} className="min-h-11 -ml-1 px-1 text-sm font-bold text-navy-600 inline-flex items-center hover:text-navy-900">
                <ChevronLeft size={18} />前の質問に戻る
              </button>
            ) : <span />}
            <span className="hidden lg:inline text-xs text-navy-500">キーボードの 1〜5 でも回答できます</span>
          </div>
          {index === 0 && (
            <div className="mt-1 pt-2 border-t border-navy-100 flex flex-wrap gap-x-5">
              <button type="button" onClick={props.onSkip} className="min-h-11 text-sm font-bold text-navy-600 inline-flex items-center gap-1.5 hover:underline">
                <FastForward size={16} />診断をスキップして業界を見る
              </button>
              <button type="button" onClick={props.onImport} className="min-h-11 text-sm font-bold text-blue-700 inline-flex items-center gap-1.5 hover:underline">
                <Upload size={16} />適性検査の結果を取り込む
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <h2 className="mt-6 text-2xl font-bold text-navy-900">{total}問すべてに答えました</h2>
          <p className="mt-2 text-sm text-navy-600 leading-relaxed">あなたの「安定性」「成長性」の希望と、6つの業界の近さを計算します。</p>
        </>
      )}
    </div>
  )
}

// ---- 診断結果 -----------------------------------------------------------
function ResultScreen({ meta, me, axes, rows, mode, onFit, onAdjust, onSlide, onReset }: {
  meta: Meta; me: Me; axes: Axes; rows: IndustryList | null; mode: DataMode
  onFit: () => void; onAdjust: () => void; onSlide: (a: Axes) => void; onReset: () => void
}) {
  const label = (k: AxisKey) => meta.axes.find((a) => a.key === k)!.label
  const feedback = me.state.feedback
  const level = (v: number) => (v >= 4 ? '高め' : v <= 2 ? '低め' : '真ん中')

  return (
    <div className="px-5 pt-5 pb-6 lg:px-8 lg:pt-8 lg:max-w-5xl">
      <p className="text-sm font-bold text-blue-700">診断結果</p>
      <h2 className="text-xl font-bold text-navy-900 mt-1 lg:text-2xl">あなたの希望</h2>
      <div className="lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="mt-2 max-w-md mx-auto w-full">
          {rows ? <ValueMap points={rows.items} you={axes} /> : <div className="h-64"><Skeleton lines={6} /></div>}
          <p className="text-xs text-navy-500 text-center">「私」に近い業界ほど、相性が高くなります。</p>
          <SourceNote mode={mode} className="text-center" />
        </div>
        <div className="lg:pt-4">
          <Card className="p-4">
            <p className="leading-relaxed text-navy-800">
              あなたは<b>{label('stability')}が{level(axes.stability)}（{axes.stability}）</b>、<b>{label('growth')}が{level(axes.growth)}（{axes.growth}）</b>の希望です。
            </p>
            {me.clarity.level === 'low' && (
              <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex gap-1.5"><Info size={16} className="shrink-0 mt-0.5" />{me.clarity.message}</p>
            )}
            <p className="mt-2 text-xs text-navy-500">8つの質問への回答を、安定性・成長性ごとに平均した値が目安になります。あなたを決めつけるものではありません。</p>
          </Card>

          <div className="mt-5">
            <p className="font-bold text-navy-900">この結果はしっくりきますか？<span className="block text-xs font-normal text-navy-500">答えなくても、下のボタンで次へ進めます</span></p>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <Btn variant={feedback === 'fit' ? 'primary' : 'secondary'} ariaPressed={feedback === 'fit'} onClick={onFit}>しっくりくる</Btn>
              <Btn variant={feedback === 'adjust' ? 'primary' : 'secondary'} ariaPressed={feedback === 'adjust'} onClick={onAdjust}>少し違う</Btn>
            </div>
            {feedback === 'fit' && <p className="mt-3 text-sm text-navy-700">ありがとうございます。この結果をもとに、合いそうな業界を探します。</p>}
            {feedback === 'adjust' && (
              <Card className="mt-3 p-4">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-navy-800 flex items-center gap-1.5"><SlidersHorizontal size={18} />自分で調整する</p>
                  <button type="button" className="min-h-11 px-2 text-sm font-bold text-blue-700" onClick={onReset}>元に戻す</button>
                </div>
                <div className="mt-2 space-y-2">
                  {meta.axes.map((a) => (
                    <label key={a.key} className="block">
                      <span className="flex justify-between text-sm font-bold text-navy-700"><span>{a.label}<span className="font-normal text-navy-500">（{a.hint}）</span></span><span className="tabular-nums">{axes[a.key]}</span></span>
                      <input type="range" min={1} max={5} step={1} value={axes[a.key]} className="w-full h-11" aria-valuetext={`${axes[a.key]}（1〜5）`}
                        onChange={(e) => onSlide({ ...axes, [a.key]: Number(e.target.value) })} />
                    </label>
                  ))}
                </div>
                <p className="text-xs text-navy-600 mb-1">重視したい軸は右へ、そうでない軸は左へ動かします（1＝あまり重視しない／5＝とても重視する）。</p>
                <p className="text-xs text-navy-500">調整した結果は自動で保存され、相性スコアに反映されます。</p>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

// ---- 業界の一覧 ---------------------------------------------------------
function ListScreen({ list, skipped, failed, onOpen, onDiagnose, onRetry }: {
  list: IndustryList | null; skipped: boolean; failed: boolean; onOpen: (id: string) => void; onDiagnose: () => void; onRetry: () => void
}) {
  const rows = list?.items ?? null
  return (
    <div className="pt-4 pb-6 lg:px-6 lg:pt-6">
      <div className="px-5 lg:px-0">
        <h2 className="text-xl font-bold text-navy-900 lg:sr-only">合いそうな業界</h2>
        <p className="text-sm text-navy-600 mt-1 lg:mt-0">
          {skipped ? 'EDINETのデータから集計した6業界です。診断すると、あなたに近い順に並びます。' : 'あなたの希望（安定性・成長性）に近い順に、6業界を並べています。'}
        </p>
        <SourceNote mode={list?.dataMode} className="mt-1" />
      </div>
      {skipped && (
        <div className="mx-5 lg:mx-0 mt-3 rounded-2xl bg-blue-50 border border-blue-100 p-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center gap-3">
          <p className="flex-1 text-sm text-navy-800">診断をスキップしているため、相性スコアは表示していません。</p>
          <Btn onClick={onDiagnose} className="shrink-0">診断する（約10秒）</Btn>
        </div>
      )}
      {list?.noMatch && !skipped && (
        <div className="mx-5 lg:mx-0 mt-3 rounded-2xl bg-amber-50 border border-amber-200 p-4" role="status">
          <p className="font-bold text-amber-900 flex items-center gap-1.5"><TriangleAlert size={18} />志向に近い業界が見つかりませんでした</p>
          <p className="mt-1 text-sm text-amber-900 leading-relaxed">あなたの希望は、6業界のどれからも離れています。下の並びは「まだ近いほう」の目安です。希望を少し変えると、近い業界が見つかるかもしれません。</p>
          <Btn variant="secondary" onClick={onDiagnose} className="mt-2">診断をやり直す</Btn>
        </div>
      )}
      {list?.lowContrast && !list.noMatch && !skipped && (
        <p className="mx-5 lg:mx-0 mt-3 text-sm text-navy-700 bg-navy-50 rounded-xl px-3 py-2 flex gap-1.5">
          <Info size={16} className="shrink-0 mt-0.5" />6業界の相性が近い値になっています。順位よりも、各業界の「あなたとの差」を見て選んでください。
        </p>
      )}
      {failed && rows === null ? <ErrorState onRetry={onRetry} /> : (
      <ul className="mt-3 px-5 lg:px-0 grid grid-cols-1 md:grid-cols-2 gap-3 lg:gap-4" aria-busy={rows === null} aria-label="業界の一覧">
        {rows === null && [0, 1, 2].map((i) => <li key={i}><Card className="p-4"><Skeleton lines={4} /></Card></li>)}
        {rows?.map((r, idx) => (
          <li key={r.id} className="anim-pop" style={{ animationDelay: `${Math.min(idx, 5) * 40}ms`, animationFillMode: 'backwards' }}>
            {/* カード全体をタップできる。見出しの中のボタンが「リンク」になるので、読み上げでも業界名で探せる */}
            <Card className="relative h-full p-4 transition hover:border-navy-200 hover:shadow-md active:bg-navy-50/60 focus-within:ring-2 focus-within:ring-blue-600">
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-navy-500 flex items-center gap-1 flex-wrap">
                    {r.companyCount !== null && <><Users size={12} />{r.companyCount}社を集計</>}
                    {r.rank !== null && !list?.noMatch && (
                      <span className={`ml-2 rounded-full px-2 py-0.5 ${r.rank === 1 ? 'text-white bg-blue-600' : 'text-navy-700 bg-navy-50'}`}>{r.tie ? `同着${r.rank}位` : r.rank === 1 ? '1位・いちばん近い' : `${r.rank}位`}</span>
                    )}
                  </p>
                  <h3 className="mt-1 text-lg font-bold text-navy-900 leading-snug">
                    <button type="button" onClick={() => onOpen(r.id)} className="text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">{r.name}</button>
                  </h3>
                </div>
                {r.score !== null && (
                  <div className="text-right shrink-0">
                    <p className="text-xs font-bold text-navy-500">相性</p>
                    <p className="text-2xl font-bold text-blue-700 tabular-nums leading-none">{r.score}<span className="text-sm">%</span></p>
                  </div>
                )}
              </div>
              {r.score !== null && (
                <div className="mt-2 h-1.5 rounded-full bg-navy-100 overflow-hidden" aria-hidden><div className="h-full rounded-full bg-blue-600" style={{ width: `${r.score}%` }} /></div>
              )}
              {r.reason && <p className="mt-3 text-[15px] font-bold text-navy-900 leading-relaxed">{r.reason}</p>}
              <p className="mt-2 text-sm text-navy-600 leading-relaxed">{r.feature}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Tag>安定性 {r.stability.toFixed(1)}</Tag><Tag>成長性 {r.growth.toFixed(1)}</Tag>
                {r.tags.map((t) => <Tag key={t}>{t}</Tag>)}
              </div>
              <p className="mt-3 text-sm font-bold text-blue-700 inline-flex items-center" aria-hidden>業界紹介を見る<ChevronRight size={18} /></p>
            </Card>
          </li>
        ))}
      </ul>
      )}
    </div>
  )
}

// ---- 業界紹介 -----------------------------------------------------------
function DetailScreen({ industryId, reloadKey, skipped, you, points, onError, onDiagnose }: {
  industryId: string; reloadKey: string; skipped: boolean; you: Axes | null
  points: { id: string; name: string; stability: number; growth: number }[]; onError: (e: unknown) => void; onDiagnose: () => void
}) {
  const [d, setD] = useState<IndustryDetailData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    setD(null); setFailed(false)
    api.getIndustry(industryId).then((x) => { if (alive) setD(x) }).catch((e) => { if (alive) { setFailed(true); onError(e) } })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [industryId, reloadKey, attempt])

  if (failed) return <ErrorState onRetry={() => setAttempt((a) => a + 1)} />
  if (!d) return <div className="px-5 pt-6 space-y-4" aria-busy><Skeleton lines={3} /><Card className="p-4"><Skeleton lines={7} /></Card></div>
  const m = d.match
  const hasMetrics = d.metrics.length > 0
  return (
    <div className="px-5 pt-5 pb-6 lg:px-8 lg:pt-8 lg:max-w-5xl">
      {d.companyCount !== null && <p className="text-xs font-bold text-navy-500 flex items-center gap-1"><Users size={12} />{d.companyCount}社を集計</p>}
      <div className="flex items-start gap-3">
        <h2 className="flex-1 text-2xl font-bold text-navy-900 leading-snug">{d.name}</h2>
        {m && (
          <div className="text-right shrink-0">
            <p className="text-xs font-bold text-navy-500"><Term k="相性スコア">相性</Term></p>
            <p className="text-3xl font-bold text-blue-700 tabular-nums leading-none">{m.score}<span className="text-base">%</span></p>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">{d.tags.map((t) => <Tag key={t}>{t}</Tag>)}</div>
      {m && <p className="mt-3 text-sm text-navy-800 leading-relaxed">{m.reason}</p>}

      <div className="lg:max-w-2xl"><AskAI key={d.id} industryId={d.id} industryName={d.name} mode={d.ask.mode} starters={d.ask.starters} /></div>

      <div className="lg:grid lg:grid-cols-2 lg:gap-x-5 lg:items-start">
      <div>
      <Card className="mt-4 p-4">
        <h3 className="font-bold text-navy-900 flex items-center gap-1.5"><Compass size={18} className="text-blue-600" />どんな業界？</h3>
        <p className="mt-1.5 text-navy-800 leading-relaxed whitespace-pre-line">{d.summary}</p>
        {d.definition && <p className="mt-2 text-xs text-navy-500 leading-relaxed">この業界の分け方：{d.definition}</p>}
        {d.fit && <>
          <h3 className="mt-4 font-bold text-navy-900 flex items-center gap-1.5"><ThumbsUp size={18} className="text-blue-600" />向いている人</h3>
          <p className="mt-1.5 text-navy-800 leading-relaxed">{d.fit}</p>
        </>}
        {d.caution && <>
          <h3 className="mt-4 font-bold text-navy-900 flex items-center gap-1.5"><TriangleAlert size={18} className="text-amber-600" />注意したいこと</h3>
          <p className="mt-1.5 text-navy-800 leading-relaxed">{d.caution}</p>
        </>}
      </Card>

      </div>
      <div>
      {/* 解説文が「安定性スコア」「成長性スコア」という言葉を使うので、この2つを必ず併記する */}
      <Card className="mt-4 p-4">
        <h3 className="font-bold text-navy-900 flex items-center gap-1.5"><ChartNoAxesColumn size={18} className="text-blue-600" />この業界のスコア（1〜5）</h3>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {([['安定性スコア', d.stability, d.stabilityN], ['成長性スコア', d.growth, d.growthN]] as const).map(([label, v, n]) => (
            <div key={label} className="rounded-xl bg-navy-50 p-3">
              <p className="text-xs font-bold text-navy-600"><Term k={label}>{label}</Term></p>
              <p className="text-3xl font-bold text-navy-900 tabular-nums leading-tight">{v.toFixed(2)}</p>
              {n !== null && <p className="text-xs text-navy-500">{n}社から算出</p>}
            </div>
          ))}
        </div>
        {d.dataMode === 'provisional' && <p className="mt-2 text-xs text-amber-800">※いまは概算値です。DBにつながると、実際の集計値に切り替わります。</p>}
        <div className="mt-3 max-w-sm mx-auto"><ValueMap points={points} you={skipped ? null : you} activeId={d.id} /></div>
        <p className="text-xs text-navy-500 text-center">全上場企業の分布をもとにした相対値です。6業界のスコアは狭い範囲に集まります。</p>
      </Card>

      {skipped && (
        <Card className="mt-4 p-4 bg-blue-50 border-blue-100">
          <h3 className="font-bold text-navy-900">あなたの希望との差</h3>
          <p className="mt-1 text-sm text-navy-800">診断（約10秒）すると、あなたの希望とこの業界の違いが見られます。</p>
          <Btn className="mt-3 w-full" onClick={onDiagnose}>診断する</Btn>
        </Card>
      )}
      {m && !skipped && (
        <Card className="mt-4 p-4">
          <h3 className="font-bold text-navy-900">あなたの希望との差</h3>
          <ul className="mt-2 divide-y divide-navy-100">
            {m.axes.map((a) => (
              <li key={a.axis} className="py-2 flex items-center justify-between gap-2 text-sm">
                <span className="font-bold text-navy-700">{a.label}</span>
                <span className="tabular-nums text-navy-600">希望 {a.you}／業界 {a.industry.toFixed(1)}
                  <b className={`ml-2 ${Math.abs(a.diff) <= 0.5 ? 'text-blue-700' : 'text-navy-900'}`}>
                    {Math.abs(a.diff) <= 0.5 ? '近い' : a.diff > 0 ? `業界が${a.diff.toFixed(1)}高い` : `業界が${(-a.diff).toFixed(1)}低い`}
                  </b>
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-navy-500">
            相性は、あなたの希望と業界のスコアの「距離」から計算しています（年収は使っていません）。
          </p>
        </Card>
      )}

      <Card className="mt-4 p-4">
        <h3 className="font-bold text-navy-900">業界の数字（最新年度）</h3>
        {hasMetrics ? (
          <>
            <p className="mt-1 text-xs text-navy-600 leading-relaxed">会社ごとの差が大きいため、<Term k="中央値">中央値</Term>と、真ん中の半分の会社が入る範囲（<Term k="四分位">25〜75%</Term>）で示します。</p>
            <dl className="mt-2 divide-y divide-navy-100">
              {d.metrics.map((x) => {
                const med = fmtMetric(x.unit, x.median)
                const lo = fmtMetric(x.unit, x.p25), hi = fmtMetric(x.unit, x.p75)
                return (
                  <div key={x.key} className="py-2 flex items-center justify-between gap-2">
                    <dt className="text-sm text-navy-700">
                      {x.key === 'profit_margin' ? <Term k="経常利益率">{x.label}</Term> : x.key === 'equity_ratio' ? <Term k="自己資本比率">{x.label}</Term> : x.label}
                    </dt>
                    <dd className="text-right">
                      <span className={`block text-sm tabular-nums ${med ? 'font-bold text-navy-900' : 'text-navy-500'}`}>{med ?? '準備中'}</span>
                      {lo && hi && <span className="block text-xs text-navy-500 tabular-nums">{lo}〜{hi}{x.n !== null && `（${x.n}社）`}</span>}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </>
        ) : <p className="mt-2 text-sm text-navy-500">業界の数字は準備中です（DBにつながると表示されます）。</p>}
      </Card>

      <Card className="mt-4 p-4">
        <h3 className="font-bold text-navy-900">推移</h3>
        <TrendChart trend={d.trend} />
      </Card>
      </div>
      </div>

      <p className="mt-3 text-xs text-navy-500 leading-relaxed">{d.referenceNote}</p>
      <SourceNote mode={d.dataMode} className="mt-1" />
    </div>
  )
}

// ---- ホーム -------------------------------------------------------------
function HomeScreen({ me, setItems, nextAction, onFeature, onSeeResult }: {
  me: Me; setItems: (v: HomeItem[]) => void
  nextAction: { text: string; onClick: () => void }; onFeature: (id: FeatureId) => void; onSeeResult: () => void
}) {
  const [editing, setEditing] = useState(false)
  const items = me.state.home
    const skipped = me.state.skipped
  const move = (i: number, d: -1 | 1) => {
    const next = [...items]
    const j = i + d
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setItems(next)
  }
  const visible = items.filter((x) => x.visible)

  return (
    <div className="px-5 pt-4 pb-6 lg:px-8 lg:pt-8 lg:max-w-3xl">
      <button type="button" onClick={nextAction.onClick} className="w-full text-left rounded-2xl bg-navy-800 text-white p-4 flex items-center gap-3 hover:bg-navy-700 transition active:scale-[0.99]">
        <div className="flex-1">
          <p className="text-xs font-bold text-blue-200">次にやること</p>
          <p className="mt-1 font-bold leading-snug">{nextAction.text}</p>
        </div>
        <span className="size-10 rounded-full bg-white/10 flex items-center justify-center shrink-0"><ArrowRight size={20} /></span>
      </button>

      {skipped ? (
        <p className="mt-3 text-sm text-navy-600">診断をスキップしています。診断すると、相性の高い順に業界が並びます。</p>
      ) : (
        <button type="button" onClick={onSeeResult} className="mt-3 w-full min-h-11 text-left text-sm text-navy-600 flex items-center gap-1 hover:text-navy-900">
          あなたの希望：<b className="text-navy-800">安定性 {me.axes.stability}・成長性 {me.axes.growth}</b><ChevronRight size={16} className="ml-auto" />
        </button>
      )}

      <h2 className="mt-4 text-xl font-bold text-navy-900">ほかにできること</h2>
      {!editing ? (
        <>
          <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {visible.map(({ id }) => {
              const f = HOME_FEATURES[id]
              return (
                <button key={id} type="button" onClick={() => onFeature(id)}
                  className="w-full min-h-16 rounded-2xl border border-navy-100 bg-white px-4 py-3 flex items-center gap-3 text-left hover:bg-navy-50 transition active:scale-[0.99]">
                  <span className="size-11 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">{f.icon}</span>
                  <span className="flex-1">
                    <span className="block font-bold text-navy-900">{f.label}</span>
                    <span className="block text-xs text-navy-500">{f.desc}</span>
                  </span>
                  <ChevronRight size={20} className="text-navy-400" />
                </button>
              )
            })}
            {visible.length === 0 && <p className="text-sm text-navy-500 py-6 text-center lg:col-span-2">表示する機能がありません。下の「機能を並べ替える」から表示を戻せます。</p>}
          </div>
          <button type="button" onClick={() => setEditing(true)} className="mt-3 w-full min-h-12 rounded-xl text-sm font-bold text-blue-700 inline-flex items-center justify-center gap-1.5 hover:bg-blue-50">
            <SlidersHorizontal size={16} />機能を並べ替える
          </button>
        </>
      ) : (
        <div className="mt-3">
          <p className="text-xs text-navy-500 mb-2">目のマークで表示・非表示、矢印で順番を変えられます。自動で保存されます。</p>
          <ul className="space-y-2">
            {items.map((it, i) => (
              <li key={it.id} className={`rounded-2xl border px-2 py-1.5 flex items-center gap-1 ${it.visible ? 'border-navy-200 bg-white' : 'border-navy-100 bg-navy-50 text-navy-600'}`}>
                <button type="button" aria-label={`${HOME_FEATURES[it.id].label}を表示`} aria-pressed={it.visible}
                  onClick={() => setItems(items.map((x) => (x.id === it.id ? { ...x, visible: !x.visible } : x)))}
                  className="size-11 inline-flex items-center justify-center rounded-lg hover:bg-navy-50">
                  {it.visible ? <Eye size={20} className="text-blue-700" /> : <EyeOff size={20} />}
                </button>
                <span className="flex-1 font-bold">{HOME_FEATURES[it.id].label}</span>
                <button type="button" aria-label={`${HOME_FEATURES[it.id].label}を上へ`} disabled={i === 0} onClick={() => move(i, -1)} className="size-11 inline-flex items-center justify-center rounded-lg hover:bg-navy-50 disabled:opacity-30"><ChevronUp size={20} /></button>
                <button type="button" aria-label={`${HOME_FEATURES[it.id].label}を下へ`} disabled={i === items.length - 1} onClick={() => move(i, 1)} className="size-11 inline-flex items-center justify-center rounded-lg hover:bg-navy-50 disabled:opacity-30"><ChevronDown size={20} /></button>
              </li>
            ))}
          </ul>
          <Btn className="w-full mt-4 lg:w-auto lg:px-10" onClick={() => setEditing(false)}><Check size={18} />完了</Btn>
        </div>
      )}
    </div>
  )
}

// ---- 設定 ---------------------------------------------------------------
function SettingsScreen({ me, meta, onDelete, onRetake }: { me: Me; meta: Meta; onDelete: () => void; onRetake: () => void }) {
  return (
    <div className="px-5 pt-4 pb-6 lg:px-8 lg:pt-8 grid gap-4 lg:grid-cols-2 lg:items-start">
      <h2 className="text-xl font-bold text-navy-900 lg:sr-only">設定</h2>

      <Card className="p-4">
        <p className="font-bold text-navy-900">診断</p>
        <Btn variant="secondary" className="w-full mt-2" onClick={onRetake}><RotateCcw size={18} />診断をやり直す</Btn>
        <p className="mt-3 text-xs text-navy-500 flex items-start gap-1.5">
          <Sparkles size={14} className="shrink-0 mt-px text-blue-600" />
          マッチングは業界単位です。{meta.source}のデータをもとにしています。
        </p>
      </Card>

      <Card className="p-4">
        <p className="font-bold text-navy-900 flex items-center gap-1.5"><ShieldCheck size={18} className="text-blue-600" />データとプライバシー</p>
        <ul className="mt-2 space-y-1.5 text-sm text-navy-700">
          <li className="flex gap-2"><Database size={16} className="shrink-0 mt-0.5 text-navy-500" />診断の回答と操作の状態を、ミツカルのサーバーに匿名で保存しています。名前やメールアドレスは保存しません。</li>
          <li className="flex gap-2"><CalendarClock size={16} className="shrink-0 mt-0.5 text-navy-500" />最後に使ってから{me.storage.retentionDays}日たつと自動で削除されます（今のままなら{me.storage.expiresOn}）。</li>
        </ul>
        <Btn variant="danger" className="w-full mt-3" onClick={onDelete}><Trash2 size={18} />入力したデータをすべて削除</Btn>
      </Card>
    </div>
  )
}
// =====================================================================
// App本体（画面遷移と状態管理）
// =====================================================================
type Patch = Parameters<typeof api.updateMe>[0]

export default function App() {
  const [boot, setBoot] = useState<'loading' | 'ready' | 'error'>('loading')
  const [meta, setMeta] = useState<Meta | null>(null)
  const [me, setMe] = useState<Me | null>(null)
  const [screen, setScreen] = useState<Screen>('welcome')
  // 診断の入力途中（「診断結果を見る」でサーバーに保存）
  const [quizIndex, setQuizIndex] = useState(0)
  const [draftAnswers, setDraftAnswers] = useState<(number | null)[]>([])
  const [submitting, setSubmitting] = useState(false)
  // スライダーをすぐ反応させるための一時的な値
  const [localAxes, setLocalAxes] = useState<Axes | null>(null)
  const [list, setList] = useState<IndustryList | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [modal, setModal] = useState<'delete' | null>(null)
  const [term, setTerm] = useState<TermKey | null>(null)
  const [netError, setNetError] = useState<string | null>(null)
  const [listFailed, setListFailed] = useState(false)
  const [listTry, setListTry] = useState(0)
  const mainRef = useRef<HTMLElement>(null)
  const firstScreen = useRef(true)

  // ---- サーバーへの保存（順番を守るためキューに積む。スライダーなどは少し待ってまとめて送る） ----
  const queue = useRef<Promise<unknown>>(Promise.resolve())
  const pending = useRef<Record<string, Patch>>({})
  const timers = useRef<Record<string, number>>({})

  const resetLocal = useCallback(() => {
    setMe(null); setList(null); setSelectedId(null); setLocalAxes(null)
    setDraftAnswers([]); setQuizIndex(0); setModal(null); setTerm(null)
  }, [])

  const onError = useCallback((e: unknown) => {
    if (e instanceof ApiError) {
      if (e.status === 0) return setNetError(e.message)
      if (e.code === 'no_session' || e.code === 'not_diagnosed') {
        resetLocal(); setScreen('welcome')
        return setToast('保存されたデータが見つかりませんでした。診断からはじめてください')
      }
      return setToast(e.message)
    }
    setToast('エラーが発生しました。もう一度お試しください')
  }, [resetLocal])

  const enqueue = useCallback((fn: () => Promise<Me>) => {
    const p = queue.current.then(fn).then((m) => { setMe(m); setNetError(null); return m })
    queue.current = p.catch(() => undefined)
    return p
  }, [])

  const save = useCallback((patch: Patch) => enqueue(() => api.updateMe(patch)).catch((e) => { onError(e); return null }), [enqueue, onError])

  const runPending = useCallback((key: string) => {
    const p = pending.current[key]
    if (!p) return
    delete pending.current[key]
    window.clearTimeout(timers.current[key])
    void save(p)
  }, [save])

  const schedule = useCallback((key: string, patch: Patch) => {
    pending.current[key] = patch
    window.clearTimeout(timers.current[key])
    timers.current[key] = window.setTimeout(() => runPending(key), 350)
  }, [runPending])

  const flush = useCallback(async () => {
    Object.keys(pending.current).forEach(runPending)
    await queue.current
  }, [runPending])

  /** 画面上はすぐ変え、サーバーにも保存する（楽観的更新） */
  const patchLocal = (patch: Partial<Me['state']>) => setMe((m) => (m ? { ...m, state: { ...m.state, ...patch } } : m))

  // ---- 起動：サーバーから続きを読み込む ----
  const loadAll = useCallback(async () => {
    setBoot('loading')
    try {
      const [mt, m] = await Promise.all([api.meta(), api.me()])
      setMeta(mt)
      setNetError(null)
      if (m.exists && m.state.diagnosed) {
        setMe(m)
        setScreen((s) => (s === 'welcome' || s === 'quiz' ? 'home' : s))
      } else {
        setMe(m.exists ? m : null)
      }
      setBoot('ready')
    } catch {
      setBoot('error')
    }
  }, [])
  useEffect(() => { void loadAll() }, [loadAll])

  useEffect(() => { document.title = SCREEN_TITLE[screen] ? `${SCREEN_TITLE[screen]} | ミツカル` : 'ミツカル（プロトタイプ）' }, [screen])
  // スマホの「戻る」操作（端のスワイプ／戻るボタン）で、アプリの前の画面に戻れるようにする
  const meRef = useRef(me); meRef.current = me
  useEffect(() => {
    history.replaceState({ s: 'welcome' }, '')
    const onPop = (e: PopStateEvent) => {
      const t = (e.state as { s?: Screen } | null)?.s
      if (!t) return
      setTerm(null); setModal(null)
      setScreen(t !== 'welcome' && t !== 'quiz' && !meRef.current?.state.diagnosed ? 'welcome' : t)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  useEffect(() => {
    window.scrollTo(0, 0)
    // 画面を切り替えたら、キーボード・読み上げの操作位置を本文の先頭に移す
    if (firstScreen.current) { firstScreen.current = false; return }
    mainRef.current?.focus({ preventScroll: true })
  }, [screen, selectedId])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setTerm(null); setModal(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- 業界一覧の読み込み（診断結果が変わったら読み直す） ----
  const profileKey = me ? JSON.stringify([me.axes, me.state.skipped]) : ''
  const needRows = screen === 'list' || screen === 'result' || (screen === 'detail' && list === null)
  useEffect(() => {
    if (!me?.state.diagnosed || !needRows) return
    let alive = true
    setListFailed(false)
    ;(async () => {
      await flush()
      try {
        const r = await api.getIndustries()
        if (alive) setList(r)
      } catch (e) {
        if (alive) { setListFailed(true); onError(e) }
      }
    })()
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needRows, screen, profileKey, listTry])

  const go = (s: Screen) => {
    if (screen === 'result' && s !== 'result') void flush().then(() => setLocalAxes(null))
    setTerm(null)
    if (s !== screen) history.pushState({ s }, '')
    setScreen(s)
  }

  // ---- 操作 ----
  const startQuiz = () => {
    setDraftAnswers(Array(meta?.questions.length ?? 8).fill(null))
    setQuizIndex(0)
    go('quiz')
  }

  const finishQuiz = async () => {
    if (draftAnswers.some((a) => a === null)) return
    setSubmitting(true)
    try {
      await flush()
      const m = await api.saveDiagnosis({ answers: draftAnswers as number[] })
      setMe(m); setLocalAxes(null); setList(null)
      go('result')
    } catch (e) {
      onError(e)
    } finally {
      setSubmitting(false)
    }
  }

  /** 診断をスキップして業界一覧へ（相性スコアなしで6業界を見られる） */
  const skipDiagnosis = async () => {
    try {
      const m = await api.skipDiagnosis()
      setMe(m); setLocalAxes(null); setList(null)
      go('list')
    } catch (e) {
      onError(e)
    }
  }

  const openIndustry = (id: string) => { setSelectedId(id); go('detail') }

  const deleteAll = async () => {
    try {
      await flush()
      await api.deleteAll()
      resetLocal(); setScreen('welcome')
      setToast('入力したデータをすべて削除しました')
    } catch (e) {
      onError(e)
    }
  }

  const onFeature = (id: FeatureId) => {
    if (id === 'match') go('list')
    if (id === 'retake') startQuiz()
  }

  // ---- 表示用の値 ----
  const axes = localAxes ?? me?.axes ?? null
  const skipped = !!me?.state.skipped
  const showNav = !!me?.state.diagnosed && screen !== 'welcome' && screen !== 'quiz'
  const showHeader = screen !== 'welcome' && screen !== 'quiz'
  const rows = list?.items ?? null
  const curIdx = rows?.findIndex((r) => r.id === selectedId) ?? -1
  const nextIndustry = rows && curIdx >= 0 ? rows[curIdx + 1] : undefined

  const nextAction = useMemo(() => {
    if (me?.state.skipped) return { text: '診断して、自分に近い業界を調べよう', target: 'quiz' as const }
    return { text: '相性の高い業界から見てみよう', target: 'list' as const }
  }, [me])

  // ---- 画面下部の固定アクション（親指が届く位置に、その画面で一番使う操作を置く） ----
  let bottomAction: ReactNode = null
  if (screen === 'quiz' && meta && quizIndex >= meta.questions.length) {
    bottomAction = <Btn className="flex-1 lg:flex-none lg:px-10 text-lg min-h-14" disabled={submitting} onClick={finishQuiz}>{submitting ? '保存しています…' : '診断結果を見る'}<ArrowRight size={20} /></Btn>
  }
  if (screen === 'result') {
    bottomAction = <Btn className="flex-1 lg:flex-none lg:px-10" onClick={() => go('list')}>合いそうな業界を見る<ArrowRight size={18} /></Btn>
  }
  if (screen === 'detail' && selectedId) {
    // 戻る操作はヘッダーの矢印と重複するので、下は「次へ」だけ（最後の業界は「一覧にもどる」）
    bottomAction = nextIndustry ? (
      <Btn className="flex-1 lg:flex-none lg:px-8 min-w-0" onClick={() => openIndustry(nextIndustry.id)}>
        <span className="truncate">次の業界へ：{nextIndustry.name}</span><ChevronRight size={18} className="shrink-0" />
      </Btn>
    ) : (
      <Btn variant={rows ? 'primary' : 'secondary'} className="flex-1 lg:flex-none lg:px-8" onClick={() => go('list')}><ChevronLeft size={18} />{rows ? '最後の業界です。一覧にもどる' : '一覧にもどる'}</Btn>
    )
  }

  const navItems: NavItem<Screen>[] = [
    { key: 'home', label: 'ホーム', icon: <House size={22} strokeWidth={1.75} />, active: screen === 'home' || screen === 'result' },
    { key: 'list', label: '業界', icon: <Building2 size={22} strokeWidth={1.75} />, active: screen === 'list' || screen === 'detail' },
    { key: 'settings', label: '設定', icon: <Settings size={22} strokeWidth={1.75} />, active: screen === 'settings' },
  ]

  // ---- 起動中・接続できない ----
  if (boot !== 'ready' || !meta) {
    return (
      <div className="min-h-dvh bg-slate-100">
        <div className="mx-auto w-full max-w-[430px] sm:max-w-[600px] md:max-w-[720px] lg:max-w-[1200px] min-h-dvh bg-white flex flex-col items-center justify-center px-6 text-center">
          <div className="size-14 rounded-2xl bg-navy-800 text-white flex items-center justify-center"><Compass size={30} strokeWidth={1.75} /></div>
          {boot === 'error' ? (
            <>
              <p className="mt-5 font-bold text-navy-900 flex items-center gap-1.5"><WifiOff size={18} />サーバーに接続できません</p>
              <p className="mt-2 text-sm text-navy-600">通信環境を確認して、もう一度お試しください。</p>
              <Btn className="mt-6 w-full" onClick={loadAll}><RefreshCw size={18} />もう一度読み込む</Btn>
            </>
          ) : (
            <p className="mt-5 text-sm text-navy-600" role="status">読み込んでいます…</p>
          )}
        </div>
      </div>
    )
  }

  return (
    <TermContext.Provider value={setTerm}>
      <div className="min-h-dvh bg-slate-100 safe-x">
        <a href="#main" className="skip-link" onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}>本文へ移動</a>
        <div className={`mx-auto w-full min-h-dvh bg-white flex sm:shadow-xl sm:shadow-navy-900/5 max-w-[430px] sm:max-w-[600px] md:max-w-[720px] lg:max-w-[1200px]`}>
          {showNav && <Sidebar items={navItems} onNav={go} />}

          <div className="flex-1 min-w-0 min-h-dvh flex flex-col">
            {showHeader && <AppHeader title={SCREEN_TITLE[screen]} onBack={screen === 'detail' ? () => go('list') : undefined} />}
            {netError && (
              <div className="sticky top-14 z-20 bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-sm text-amber-900" role="alert">
                <WifiOff size={16} className="shrink-0" /><span className="flex-1">{netError}</span>
                <button type="button" onClick={() => { setNetError(null); void loadAll() }} className="min-h-11 px-2 font-bold inline-flex items-center gap-1"><RefreshCw size={16} />再試行</button>
              </div>
            )}

            <main id="main" ref={mainRef} tabIndex={-1} key={screen} className="anim-screen flex-1 flex flex-col">
              {screen === 'welcome' && <WelcomeScreen onStart={startQuiz} onSkip={() => void skipDiagnosis()} />}
              {screen === 'quiz' && (
                <QuizScreen meta={meta} index={quizIndex} answers={draftAnswers}
                  onAnswer={(i, v) => { setDraftAnswers((a) => { const n = [...a]; n[i] = v; return n }); setQuizIndex(i + 1) }}
                  onBack={() => (quizIndex === 0 ? go(me?.state.diagnosed ? 'home' : 'welcome') : setQuizIndex(quizIndex - 1))}
                  onImport={() => setToast('この機能は準備中です')} onSkip={() => void skipDiagnosis()} />
              )}
              {screen === 'result' && me && axes && (
                <ResultScreen meta={meta} me={me} axes={axes} rows={list} mode={list?.dataMode ?? meta.dataMode}
                  onFit={() => { setLocalAxes(null); patchLocal({ feedback: 'fit', adjusted: null }); void save({ adjusted: null, feedback: 'fit' }) }}
                  onAdjust={() => { setLocalAxes(me.axes); patchLocal({ feedback: 'adjust' }); void save({ adjusted: me.axes, feedback: 'adjust' }) }}
                  onSlide={(a) => { setLocalAxes(a); schedule('adjusted', { adjusted: a }) }}
                  onReset={() => { setLocalAxes(me.computedAxes); schedule('adjusted', { adjusted: me.computedAxes }) }} />
              )}
              {screen === 'home' && me && (
                <HomeScreen me={me} nextAction={{ text: nextAction.text, onClick: () => (nextAction.target === 'quiz' ? startQuiz() : go('list')) }}
                  onFeature={onFeature} onSeeResult={() => go('result')} setItems={(home) => { patchLocal({ home }); schedule('home', { home }) }} />
              )}
              {screen === 'list' && me && <ListScreen list={list} skipped={skipped} failed={listFailed} onOpen={openIndustry} onDiagnose={startQuiz} onRetry={() => setListTry((n) => n + 1)} />}
              {screen === 'detail' && selectedId && (
                <DetailScreen industryId={selectedId} reloadKey={profileKey} skipped={skipped} you={axes} points={rows ?? []} onError={onError} onDiagnose={startQuiz} />
              )}
              {screen === 'settings' && me && <SettingsScreen me={me} meta={meta} onDelete={() => setModal('delete')} onRetake={startQuiz} />}
            </main>

            <div className="sticky bottom-0 z-30">
              {(toast || term) && (
                <div className="absolute bottom-full inset-x-0 px-3 pb-2 space-y-2 pointer-events-none">
                  {term && (
                    <div className="anim-pop pointer-events-auto rounded-2xl bg-navy-900 text-white p-4 shadow-lg" role="dialog" aria-label={`${term}の説明`}>
                      <div className="flex items-start gap-2">
                        <div className="flex-1">
                          <p className="font-bold">{term}</p>
                          <p className="mt-1 text-sm leading-relaxed text-navy-100">{GLOSSARY[term]}</p>
                        </div>
                        <button type="button" onClick={() => setTerm(null)} className="size-11 -mr-2 -mt-2 inline-flex items-center justify-center" aria-label="閉じる"><X size={20} /></button>
                      </div>
                    </div>
                  )}
                  {toast && (
                    <div className="anim-pop rounded-xl bg-navy-900 text-white text-sm font-bold px-4 py-3 shadow-lg flex items-center gap-2" role="status">
                      <Info size={16} className="shrink-0" />{toast}
                    </div>
                  )}
                </div>
              )}
              {bottomAction && (
                <div className={`px-4 pt-2.5 lg:px-6 bg-white/95 backdrop-blur border-t border-navy-100 ${showNav ? 'pb-2.5' : 'pb-[calc(10px+env(safe-area-inset-bottom))]'}`}>
                  <div className="flex gap-2 lg:justify-end">{bottomAction}</div>
                </div>
              )}
              <p className="bg-navy-50 text-xs text-navy-500 text-center py-1 border-t border-navy-100">出典: 金融庁 EDINET</p>
              {showNav && (
                <nav className="lg:hidden bg-white border-t border-navy-100 grid grid-cols-3 pb-[env(safe-area-inset-bottom)]" aria-label="メインメニュー">
                  {navItems.map((n) => (
                    <button key={n.key} type="button" onClick={() => go(n.key)} aria-current={n.active ? 'page' : undefined}
                      className={`min-h-14 flex flex-col items-center justify-center gap-0.5 text-xs font-bold relative ${n.active ? 'text-blue-700' : 'text-navy-500'}`}>
                      {n.active && <span className="absolute top-0 h-0.5 w-8 bg-blue-600 rounded-full" />}
                      {n.icon}{n.label}
                    </button>
                  ))}
                </nav>
              )}
            </div>
          </div>
        </div>

        <Sheet open={modal === 'delete'} onClose={() => setModal(null)} title="データをすべて削除しますか？"
          footer={
            <div className="grid gap-2">
              <Btn variant="danger" onClick={() => void deleteAll()}><Trash2 size={18} />削除する</Btn>
              <Btn variant="secondary" onClick={() => setModal(null)}>キャンセル</Btn>
            </div>
          }>
          <p className="text-sm leading-relaxed text-navy-700">診断の回答とホームの並べ方がサーバーからすべて消え、はじめの画面に戻ります。元には戻せません。</p>
        </Sheet>
      </div>
    </TermContext.Provider>
  )
}
