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
  AppHeader, Btn, Card, Chip, ErrorState, Sheet, Sidebar, Skeleton, Tag, TermContext, Term, GLOSSARY, type NavItem, type TermKey,
} from './ui'
import { Check, ChevronDown, ChevronUp, Eye, EyeOff } from 'lucide-react'
import { fmtMetric, TrendChart, ValueMap } from './charts'
import { AskAI } from './ask'
import { buildInsight, fitMark, gapNote, industryTheme, INDUSTRY_ORDER, personType, ScoreGauge, topAnswers } from './insight'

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
    <div className="flex-1 flex flex-col px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-16 lg:pt-20 ">
      <div className="flex-1 flex flex-col w-full max-w-md mx-auto">
      <div className="flex-1 flex flex-col items-center justify-center text-center">
        <div className="size-16 rounded-full bg-blue-600 text-white flex items-center justify-center mb-6"><Compass size={34} strokeWidth={1.75} /></div>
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
              <span className="size-9 rounded-full border border-navy-200 bg-white text-navy-700 flex items-center justify-center shrink-0">{icon}</span>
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
/** 診断を終えた直後だけ、いちばん近い業界を一瞬大きく見せる */
let revealPending = false

function QuizScreen(props: {
  meta: Meta; index: number; answers: (number | null)[]
  onAnswer: (i: number, v: number) => void; onBack: () => void; onImport: () => void; onSkip: () => void
  onFinish: () => void; submitting: boolean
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
    <div className="flex-1 flex flex-col w-full max-w-xl lg:max-w-2xl mx-auto px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-4 lg:justify-start lg:pt-14 lg:pb-12">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} className="size-11 -ml-2 inline-flex items-center justify-center rounded-full hover:bg-navy-50" aria-label="戻る"><ChevronLeft size={24} /></button>
        <div className="flex-1 h-2 bg-navy-100 rounded-full overflow-hidden" role="progressbar" aria-label="診断の進み具合" aria-valuetext={isPrefs ? 'すべて回答済み' : `${step}/${total}問目`} aria-valuemin={0} aria-valuemax={total} aria-valuenow={isPrefs || props.submitting ? total : index}>
          <div className="h-full bg-gradient-to-r from-blue-600 to-sky-500 rounded-full transition-all duration-300" style={{ width: `${((isPrefs || props.submitting ? total : Math.min(index, total)) / total) * 100}%` }} />
        </div>
        <span className="text-sm font-bold text-navy-700 w-12 text-right tabular-nums">{isPrefs ? '最後' : `${step}/${total}`}</span>
      </div>

      {!isPrefs ? (
        <>
          {/* 質問の行数が違っても回答ボタンの位置が動かないよう、PCでは3行ぶんの高さを確保して上から並べる */}
          <div className="pt-8 lg:min-h-[11.5rem]">
            <p className="text-sm font-bold text-blue-700" aria-live="polite">質問 {step} / {total}</p>
            <h2 className="mt-2 text-2xl lg:text-3xl font-bold leading-snug text-navy-900">{meta.questions[index].text}</h2>
          </div>
          {/* スマホ：余白で回答ボタンを画面下部（親指の届く範囲）に押し下げる */}
          <div className="flex-1 min-h-8 lg:flex-none lg:min-h-0 lg:h-6" />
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
                  className={`w-full min-h-13 lg:min-h-14 px-4 rounded-xl border text-left font-bold flex items-center gap-3 transition active:scale-[0.99] ${selected ? 'bg-blue-50 border-blue-600 text-blue-700' : 'bg-white border-navy-200 text-navy-800 hover:bg-navy-50'}`}>
                  <span className={`size-6 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-blue-600' : 'border-navy-400'}`}>
                    {selected && <span className="size-2.5 rounded-full bg-blue-600" />}
                  </span>
                  <span className="flex-1">{label}</span>
                  <span className={`flex items-end gap-0.5 h-4 ${selected ? 'opacity-100' : 'opacity-70'}`} aria-hidden>{[1,2,3,4,5].map((n) => <i key={n} style={{ height: `${n * 20}%` }} className={`w-1 rounded-sm ${n <= v ? (selected ? 'bg-blue-600' : 'bg-sky-500') : 'bg-navy-200'}`} />)}</span>
                  <kbd className={`hidden lg:inline-flex size-6 items-center justify-center rounded border text-xs font-sans ${selected ? 'border-blue-300 text-blue-700' : 'border-navy-200 text-navy-500'}`}>{v}</kbd>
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
          {index > 0 && <div className="mt-1 pt-2 border-t border-transparent min-h-[6.2rem]" aria-hidden />}{/* 1問目の追加リンクと同じ高さ。質問ごとに回答ボタンの位置が動かないように */}
          {index === 0 && (
            <div className="mt-1 pt-2 border-t border-navy-100 flex flex-wrap gap-x-5 min-h-[6.2rem] content-start">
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
          <h2 className="mt-6 lg:mt-24 text-2xl lg:text-4xl lg:text-center font-bold text-navy-900">{total}問すべてに答えました</h2>
          <p className="mt-2 text-sm lg:text-base lg:text-center text-navy-600 leading-relaxed">あなたの「安定性」「成長性」の希望と、6つの業界の近さを計算します。</p>
          {/* PCでは、質問と同じ中央の列にボタンを置く（スマホは画面下の固定ボタン） */}
          <Btn className="hidden lg:inline-flex mt-8 lg:mt-10 self-center px-12 text-lg min-h-14" disabled={props.submitting} onClick={props.onFinish}>{props.submitting ? '保存しています…' : '診断結果を見る'}<ArrowRight size={20} /></Btn>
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
  const type = personType(axes)
  const effects = topAnswers(meta, me.state.answers)

  // いちばん近い業界の詳細を読み込み、「あなたの答え→この業界」の説明を作る（数字の計算はサーバーの値をそのまま使う）
  const top = rows && !rows.noMatch ? rows.items[0] : undefined
  const [topDetail, setTopDetail] = useState<IndustryDetailData | null>(null)
  useEffect(() => {
    if (!top) return
    let alive = true
    api.getIndustry(top.id).then((x) => { if (alive) setTopDetail(x) }).catch(() => undefined)
    return () => { alive = false }
  }, [top?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const insight = top && topDetail && topDetail.id === top.id ? buildInsight(topDetail, axes) : null
  const topTheme = top ? industryTheme(top.id) : null
  const [reveal, setReveal] = useState(() => revealPending && !!top)
  const [phase, setPhase] = useState(0)
  useEffect(() => {
    revealPending = false
    if (!reveal) return
    const t1 = setTimeout(() => setPhase(1), 900)
    const t2 = setTimeout(() => setReveal(false), 2300)
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="px-5 pt-5 pb-6 lg:px-8 lg:pt-8">
      {reveal && top && (
        <button type="button" onClick={() => setReveal(false)} aria-label="結果を見る" className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#f5f8fc] px-6 text-center">
          {phase === 0 ? (
            <div key="p0" className="anim-fade">
              <p className="text-sm font-bold text-navy-500 tracking-widest">YOUR TYPE</p>
              <p className="mt-3 text-3xl lg:text-5xl font-bold text-navy-900 leading-snug">{type.name}</p>
            </div>
          ) : (
            <div key="p1" className="anim-fade">
              <p className="text-sm font-bold text-navy-500 tracking-widest">BEST MATCH</p>
              <p className="mt-3 text-4xl lg:text-6xl font-bold text-navy-900">{top.name}</p>
              <p className="mt-3 text-5xl lg:text-6xl font-bold tabular-nums text-blue-600">{top.score}<span className="text-2xl text-navy-500">%</span></p>
            </div>
          )}
          <p className="absolute bottom-10 text-xs text-navy-400">タップでスキップ</p>
        </button>
      )}
      <p className="text-sm font-bold text-blue-700">診断結果</p>
      <Card className="mt-2 p-5 lg:p-7">
        <p className="text-xs font-bold text-navy-500 tracking-widest">YOUR TYPE</p>
        <h2 className="mt-1 text-3xl lg:text-4xl font-bold text-navy-900 leading-tight">{type.name}</h2>
        <p className="mt-2 text-navy-700 leading-relaxed">{type.comment}</p>
        {effects.length > 0 && (
          <div className="mt-3">
            <p className="text-xs font-bold text-navy-500">この結果に強く効いた回答</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {effects.map((e) => (
                <li key={e.label} className="text-sm font-medium text-blue-700 bg-blue-50 rounded-full px-3 py-1">{e.label}：<b>{e.value}</b></li>
              ))}
            </ul>
          </div>
        )}
      </Card>
      <div className="mt-4 lg:grid lg:grid-cols-2 lg:gap-8 lg:items-start">
        <div className="max-w-md mx-auto w-full">
          {rows ? <ValueMap points={rows.items} you={axes} activeId={rows.noMatch ? undefined : rows.items[0]?.id} /> : <div className="h-64"><Skeleton lines={6} /></div>}
          <p className="text-xs text-navy-500 text-center">「私」に近い業界ほど、相性が高くなります。</p>
          <SourceNote mode={mode} className="text-center" />
        </div>
        <div>
          <Card className="p-4">
            <p className="leading-relaxed text-navy-800">
              あなたは<b>{label('stability')}が{level(axes.stability)}（{axes.stability}）</b>、<b>{label('growth')}が{level(axes.growth)}（{axes.growth}）</b>の希望です。
            </p>
            {me.clarity.level === 'low' && (
              <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex gap-1.5"><Info size={16} className="shrink-0 mt-0.5" />{me.clarity.message}</p>
            )}
            <p className="mt-2 text-xs text-navy-500">8つの質問への回答を、安定性・成長性ごとに平均した値が目安になります。あなたを決めつけるものではありません。</p>
          </Card>

          {top && insight && topTheme && (
            <Card className="mt-4 p-5">
              <p className="text-xs font-bold text-navy-500">あなたの答え → いちばん近い業界</p>
              <p className="mt-1 text-lg font-bold text-navy-900 flex items-center gap-2">
                <span className="size-2.5 rounded-full shrink-0" style={{ background: topTheme.color }} aria-hidden />
                {top.name}
              </p>
              <p className="mt-2 text-navy-800 leading-relaxed">{insight.lead}</p>
              {insight.facts.length > 0 && (
                <ul className="mt-2 space-y-1 text-sm text-navy-700">
                  {insight.facts.map((f) => <li key={f} className="flex gap-2"><span className="mt-2.5 size-1 rounded-full bg-navy-500 shrink-0" aria-hidden />{f}</li>)}
                </ul>
              )}
            </Card>
          )}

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

// ---- 上位3業界の比較（相性が僅差でも「何が違うのか」を見せる） -----------------------
function CompareTop3({ items, axes, onOpen }: { items: IndustryList['items']; axes: Axes; onOpen: (id: string) => void }) {
  const [det, setDet] = useState<Record<string, IndustryDetailData>>({})
  const ids = items.map((i) => i.id).join(',')
  useEffect(() => {
    let alive = true
    items.forEach((i) => {
      api.getIndustry(i.id).then((d) => { if (alive) setDet((m) => ({ ...m, [i.id]: d })) }).catch(() => undefined)
    })
    return () => { alive = false }
  }, [ids]) // eslint-disable-line react-hooks/exhaustive-deps

  const metric = (id: string, key: string) => det[id]?.metrics.find((m) => m.key === key)?.median ?? null
  type Row = { label: string; cells: { text: string; sub?: string; v: number | null }[]; best: 'max' | 'closest' }
  const rows: Row[] = [
    { label: '相性', best: 'max', cells: items.map((i) => ({ text: i.score !== null ? `${i.score}%` : '—', v: i.score })) },
    { label: `安定性（希望${axes.stability}）`, best: 'closest', cells: items.map((i) => ({ text: `${i.stability.toFixed(1)} ${fitMark(i.stability - axes.stability)}`, v: -Math.abs(i.stability - axes.stability) })) },
    { label: `成長性（希望${axes.growth}）`, best: 'closest', cells: items.map((i) => ({ text: `${i.growth.toFixed(1)} ${fitMark(i.growth - axes.growth)}`, v: -Math.abs(i.growth - axes.growth) })) },
    ...([['自己資本比率', 'equity_ratio'], ['経常利益率', 'profit_margin'], ['売上の年平均成長率', 'cagr'], ['従業員数の年平均成長率', 'emp_cagr']] as const).map(([label, key]): Row => ({
      label, best: 'max', cells: items.map((i) => { const v = metric(i.id, key); return { text: fmtMetric('pct', v) ?? (det[i.id] ? '—' : '…'), v } }),
    })),
  ]
  const bestIdx = (row: Row) => {
    const vs = row.cells.map((c) => c.v)
    if (vs.every((v) => v === null)) return -1
    const top = Math.max(...vs.map((v) => v ?? -Infinity))
    return vs.indexOf(top)
  }
  const close = items.length >= 3 && items[0].score !== null && items[2].score !== null && items[0].score - items[2].score <= 5
  return (
    <Card className="mx-5 lg:mx-0 mt-3 p-4">
      <h3 className="font-bold text-navy-900">上位3業界を並べて比べる</h3>
      {close && (
        <p className="mt-1 text-sm text-navy-800 leading-relaxed">上位3業界は相性の差が小さく（{items[0].score}〜{items[2].score}%）、相性だけでは決めにくい状態です。違いは、下の数字で見てください。</p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[20rem] text-sm border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="w-[28%]" />
              {items.map((i) => {
                const th = industryTheme(i.id, 16)
                return (
                  <th key={i.id} className="pb-2 px-1 align-bottom text-left">
                    <button type="button" onClick={() => onOpen(i.id)} className="text-left font-bold text-navy-900 leading-snug hover:underline">
                      <span className="inline-block size-2 rounded-full mr-1.5" style={{ background: th.color }} aria-hidden />{i.name}
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const b = bestIdx(row)
              return (
                <tr key={row.label}>
                  <th scope="row" className="py-1.5 pr-2 text-left text-xs font-bold text-navy-600 border-t border-navy-100">{row.label}</th>
                  {row.cells.map((c, k) => (
                    <td key={k} className={`py-1.5 px-1 border-t border-navy-100 tabular-nums ${k === b ? 'font-bold text-navy-900 bg-blue-50' : 'text-navy-700'}`}>
                      {c.text}{c.sub && <span className="block text-xs font-normal text-navy-500">{c.sub}</span>}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-navy-500 leading-relaxed">色つきは、その行でいちばん良い（安定性・成長性は、希望にいちばん近い）業界です。数字は上場企業の中央値です。◎ 近い　○ やや近い　△ 離れている</p>
    </Card>
  )
}

// ---- 業界の一覧 ---------------------------------------------------------
type SortKey = 'match' | 'all' | 'stability' | 'growth'

function ListScreen({ list, axes, skipped, failed, onOpen, onDiagnose, onRetry }: {
  list: IndustryList | null; axes: Axes | null; skipped: boolean; failed: boolean; onOpen: (id: string) => void; onDiagnose: () => void; onRetry: () => void
}) {
  const [sort, setSort] = useState<SortKey>(skipped ? 'all' : 'match')
  const rows = useMemo(() => {
    const r = list?.items
    if (!r) return null
    const a = [...r]
    if (sort === 'all') return a.sort((x, y) => INDUSTRY_ORDER.indexOf(x.id) - INDUSTRY_ORDER.indexOf(y.id))
    if (sort === 'stability') return a.sort((x, y) => y.stability - x.stability)
    if (sort === 'growth') return a.sort((x, y) => y.growth - x.growth)
    return a
  }, [list, sort])
  const showFit = !!axes && !skipped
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
        <div className="mx-5 lg:mx-0 mt-3 rounded-2xl bg-white border border-[#dfe8f2] p-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center gap-3">
          <p className="flex-1 text-sm text-navy-800">診断をスキップしているため、相性スコアは表示していません。</p>
          <Btn onClick={onDiagnose} className="shrink-0">診断する（約1分）</Btn>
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


      {/* 並び替え：ワンタップで切り替え */}
      <div className="mt-3 px-5 lg:px-0 flex gap-2 overflow-x-auto no-scrollbar py-0.5" role="group" aria-label="並び替え">
        <Chip active={sort === 'match' && !skipped} onClick={() => (skipped ? onDiagnose() : setSort('match'))}>相性順</Chip>
        <Chip active={sort === 'stability'} onClick={() => setSort('stability')}>安定性が高い順</Chip>
        <Chip active={sort === 'growth'} onClick={() => setSort('growth')}>成長性が高い順</Chip>
      </div>
      {showFit && <p className="mt-2 px-5 lg:px-0 text-xs text-navy-500">◎ あなたの希望に近い　○ やや近い　△ 離れている</p>}

      {failed && rows === null ? <ErrorState onRetry={onRetry} /> : (
      <ul className="mt-3 px-5 lg:px-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4" aria-busy={rows === null} aria-label="業界の一覧">
        {rows === null && [0, 1, 2].map((i) => <li key={i}><Card className="p-4"><Skeleton lines={4} /></Card></li>)}
        {rows?.map((r) => {
          const th = industryTheme(r.id)
          const best = r.rank === 1 && r.score !== null && !list?.noMatch
          return (
          <li key={r.id}>
            {/* カード全体をタップできる。見出しの中のボタンが「リンク」になるので、読み上げでも業界名で探せる */}
            <Card className={`relative h-full p-5 transition hover:border-navy-300 focus-within:ring-2 focus-within:ring-blue-600 ${best ? '!bg-[#f2f8ff] !border-[#bdd8fa]' : ''}`}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-navy-500 flex items-center gap-2 flex-wrap">
                    <span className="size-2 rounded-full" style={{ background: th.color }} aria-hidden />
                    {best ? <span className="tracking-widest text-white bg-blue-600 rounded px-1.5 py-0.5 text-[10px]">{r.tie ? '同着1位' : 'BEST MATCH'}</span>
                      : r.rank !== null && !list?.noMatch ? <span>{r.tie ? `同着${r.rank}位` : `${r.rank}位`}</span> : null}
                    {r.companyCount !== null && <span className="font-normal">{r.companyCount}社を集計</span>}
                  </p>
                  <h3 className="mt-1 text-xl font-bold text-navy-900 leading-snug">
                    <button type="button" onClick={() => onOpen(r.id)} className="text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">{r.name}</button>
                  </h3>
                </div>
                {r.score !== null && (
                  <p className="shrink-0 text-right text-4xl font-bold tabular-nums leading-none text-navy-900">{r.score}<span className="text-base text-navy-500 font-medium">%</span></p>
                )}
              </div>
              <p className="mt-3 text-[15px] text-navy-800 leading-relaxed">{r.feature}</p>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <ScoreGauge label="安定性" value={r.stability} color="#1464c9" />
                <ScoreGauge label="成長性" value={r.growth} color="#2eb4f0" />
              </div>
              {showFit && axes && (() => {
                const g = gapNote(r, axes)
                return <p className="mt-3 text-sm text-navy-700"><b className={g.ok ? 'text-blue-700' : 'text-[#9a5a1f]'}>{g.ok ? '合う点' : 'ここがズレる'}</b>　{g.text}</p>
              })()}
              <p className="mt-3 text-sm font-bold text-blue-700 inline-flex items-center" aria-hidden>業界紹介を見る<ChevronRight size={18} /></p>
            </Card>
          </li>
        )})}
      </ul>
      )}

      {/* 6業界を先に見せ、細かく比べたい人向けの表は下に置く */}
      {!skipped && !list?.noMatch && axes && list && list.items.length >= 3 && <div className="mt-6"><CompareTop3 items={list.items.slice(0, 3)} axes={axes} onOpen={onOpen} /></div>}
    </div>
  )
}

// ---- 業界紹介 -----------------------------------------------------------
/** 画面幅の判定（PCの2カラムで推移を左に置くため） */
function useIsWide() {
  const q = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

function DetailScreen({ industryId, reloadKey, skipped, you, points, onError, onDiagnose }: {
  industryId: string; reloadKey: string; skipped: boolean; you: Axes | null
  points: { id: string; name: string; stability: number; growth: number }[]; onError: (e: unknown) => void; onDiagnose: () => void
}) {
  const [d, setD] = useState<IndustryDetailData | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const wide = useIsWide()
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
  const insight = m && !skipped && you ? buildInsight(d, you) : null
  const trendCard = (
    <Card className="mt-4 p-4">
      <h3 className="font-bold text-navy-900">推移</h3>
      <TrendChart trend={d.trend} />
    </Card>
  )
  return (
    <div className="px-5 pt-5 pb-6 lg:px-8 lg:pt-8">
      {d.companyCount !== null && <p className="text-xs font-bold text-navy-500 flex items-center gap-1"><Users size={12} />{d.companyCount}社を集計</p>}
      <div className="flex items-start gap-3">
        <h2 className="flex-1 text-3xl lg:text-4xl font-bold text-navy-900 leading-snug">{d.name}</h2>
        {m && (
          <div className="text-right shrink-0">
            <p className="text-xs font-bold text-navy-500"><Term k="相性スコア">相性</Term></p>
            <p className="text-5xl lg:text-6xl font-bold tabular-nums leading-none text-navy-900">{m.score}<span className="text-xl text-navy-500 font-medium">%</span></p>
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">{d.tags.map((t) => <Tag key={t}>{t}</Tag>)}</div>

      {insight && (
        <Card className="mt-4 p-5">
          <p className="text-xs font-bold text-navy-500">あなたの答え → {d.name}</p>
          <p className="mt-1 font-bold text-navy-900 leading-relaxed">{insight.lead}</p>
          {insight.facts.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-navy-700">
              {insight.facts.map((f) => <li key={f} className="flex gap-2"><span className="mt-2.5 size-1 rounded-full bg-navy-500 shrink-0" aria-hidden />{f}</li>)}
            </ul>
          )}
          <ul className="mt-3 flex flex-col gap-1.5">
            {insight.points.map((p) => (
              <li key={p.label} className="text-sm text-navy-700">
                <b className={p.ok ? 'text-blue-700' : 'text-[#9a5a1f]'}>{p.ok ? '合う点' : 'ズレる点'}</b>　{p.text}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-navy-500">相性は、あなたの希望と業界のスコアの「距離」から計算しています（年収は使っていません）。</p>
        </Card>
      )}

      <div><AskAI key={d.id} industryId={d.id} industryName={d.name} companyCount={d.companyCount} starters={d.ask.starters} /></div>

      <div className="lg:grid lg:grid-cols-2 lg:gap-x-5 lg:items-start">
      <div>
      <Card className="mt-4 p-4">
        <h3 className="font-bold text-navy-900 flex items-center gap-1.5"><Compass size={18} className="text-blue-600" />どんな業界？</h3>
        <p className="mt-1.5 text-navy-800 leading-relaxed whitespace-pre-line">{d.summary}</p>
        {d.companyCount !== null && (
          <p className="mt-2 text-xs text-navy-500 leading-relaxed">※数字は、上場している{d.companyCount}社の有価証券報告書をもとにしています。非上場や小規模な会社は含まれず、この数字と違うことがあります。</p>
        )}
        {d.definition && (
          <details className="group mt-3 rounded-xl bg-navy-50 border border-navy-100">
            <summary className="min-h-11 px-3 flex items-center justify-between gap-2 cursor-pointer select-none text-sm font-bold text-navy-700 list-none [&::-webkit-details-marker]:hidden">
              <span>集計対象の定義を見る{d.companyCount !== null && `（${d.companyCount}社）`}</span>
              <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <p className="px-3 pb-3 text-xs text-navy-600 leading-relaxed">{d.definition}</p>
          </details>
        )}
        {d.fit && <>
          <h3 className="mt-4 font-bold text-navy-900 flex items-center gap-1.5"><ThumbsUp size={18} className="text-blue-600" />向いている人</h3>
          <p className="mt-1.5 text-navy-800 leading-relaxed">{d.fit}</p>
        </>}
        {d.caution && <>
          <h3 className="mt-4 font-bold text-navy-900 flex items-center gap-1.5"><TriangleAlert size={18} className="text-amber-600" />注意したいこと</h3>
          <p className="mt-1.5 text-navy-800 leading-relaxed">{d.caution}</p>
        </>}
      </Card>
      {wide && trendCard}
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
        <Card className="mt-4 p-4">
          <h3 className="font-bold text-navy-900">あなたの希望との差</h3>
          <p className="mt-1 text-sm text-navy-800">診断（約1分）すると、あなたの希望とこの業界の違いが見られます。</p>
          <Btn className="mt-3 w-full" onClick={onDiagnose}>診断する</Btn>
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

      {!wide && trendCard}
      </div>
      </div>

      <p className="mt-3 text-xs text-navy-500 leading-relaxed">{d.referenceNote}</p>
    </div>
  )
}

// ---- ホーム -------------------------------------------------------------
const factCache = new Map<string, string>()

function HomeScreen({ me, list, setItems, nextAction, onFeature, onSeeResult, onOpen }: {
  me: Me; list: IndustryList | null; setItems: (v: HomeItem[]) => void
  nextAction: { text: string; onClick: () => void }; onFeature: (id: FeatureId) => void; onSeeResult: () => void; onOpen: (id: string) => void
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
  const top3 = list?.items.slice(0, 3) ?? null
  // ヒーロー用：いちばん近い業界のEDINETデータから一言ファクトを作る（取得済みは使い回してチラつかせない）
  const heroTop = list && !list.noMatch ? list.items[0] : null
  const [heroFact, setHeroFact] = useState<string | null>(() => (heroTop ? factCache.get(heroTop.id) ?? null : null))
  useEffect(() => {
    if (!heroTop) return
    const cached = factCache.get(heroTop.id)
    if (cached !== undefined) { setHeroFact(cached); return }
    let alive = true
    api.getIndustry(heroTop.id).then((d) => {
      const f = buildInsight(d, me.axes).facts[0] ?? ''
      factCache.set(heroTop.id, f)
      if (alive) setHeroFact(f)
    }).catch(() => undefined)
    return () => { alive = false }
  }, [heroTop?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="px-5 pt-4 pb-6 lg:px-8 lg:pt-8">
      {skipped ? (
        <section className="relative isolate overflow-hidden rounded-3xl bg-[#f2f8ff] border border-[#d0e4fa] p-6 lg:p-10"><span className="pointer-events-none -z-10 absolute -right-16 -top-16 size-56 rounded-full bg-sky-500/15" aria-hidden /><span className="pointer-events-none -z-10 absolute right-24 -bottom-20 size-40 rounded-full bg-blue-600/10" aria-hidden />
          <p className="text-xs font-bold text-navy-500 tracking-widest">MITSUKARU</p>
          <h2 className="mt-3 text-3xl lg:text-5xl font-bold text-navy-900 leading-tight">8問・約1分で、<br />自分に合う業界が見つかる。</h2>
          <p className="mt-3 text-navy-600 leading-relaxed">金融庁EDINETの公的データと、あなたの価値観を照らし合わせます。</p>
          <Btn className="mt-6 px-8" onClick={nextAction.onClick}>診断をはじめる<ArrowRight size={18} /></Btn>
        </section>
      ) : (
        <section className="relative isolate overflow-hidden rounded-3xl bg-[#f2f8ff] border border-[#d0e4fa] p-6 lg:p-10"><span className="pointer-events-none -z-10 absolute -right-16 -top-16 size-56 rounded-full bg-sky-500/15" aria-hidden /><span className="pointer-events-none -z-10 absolute right-24 -bottom-20 size-40 rounded-full bg-blue-600/10" aria-hidden />
          <p className="text-xs font-bold text-navy-500 tracking-widest">YOUR TYPE</p>
          <button type="button" onClick={onSeeResult} className="mt-2 text-left block">
            <span className="block text-2xl lg:text-4xl font-bold text-navy-900 leading-snug">{personType(me.axes).name}</span>
            <span className="block mt-1 text-sm text-navy-500">安定性 {me.axes.stability}・成長性 {me.axes.growth}　診断結果を見る →</span>
          </button>
          {heroTop ? (
            <div className="mt-6 pt-6 border-t border-[#dfe8f2] flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs font-bold text-blue-700 tracking-widest">BEST MATCH</p>
                <button type="button" onClick={() => onOpen(heroTop.id)} className="mt-1 text-left text-3xl lg:text-4xl font-bold text-navy-900 hover:underline underline-offset-4">{heroTop.name}</button>
                {heroFact && <p className="mt-2 text-navy-700 leading-relaxed">{heroFact}</p>}
              </div>
              {heroTop.score !== null && <p className="shrink-0 text-6xl lg:text-7xl font-bold tabular-nums leading-none text-blue-600">{heroTop.score}<span className="text-2xl text-navy-500 font-medium">%</span></p>}
            </div>
          ) : <div className="mt-6 pt-6 border-t border-[#dfe8f2]"><Skeleton lines={2} /></div>}
          <Btn className="mt-6 px-8" onClick={nextAction.onClick}>相性の高い業界を見る<ArrowRight size={18} /></Btn>
        </section>
      )}

      {!skipped && (
        <>
          <h2 className="mt-8 text-xl font-bold text-navy-900">{list?.noMatch ? 'まだ近い業界（目安）' : 'あなたに近い業界 トップ3'}</h2>
          <ul className="mt-3 grid gap-2.5 lg:grid-cols-3" aria-busy={top3 === null} aria-label="相性トップ3の業界">
            {top3 === null && [0, 1, 2].map((i) => <li key={i}><Card className="p-4"><Skeleton lines={2} /></Card></li>)}
            {top3?.map((r) => {
              const th = industryTheme(r.id)
              return (
                <li key={r.id}>
                  <button type="button" onClick={() => onOpen(r.id)}
                    className="w-full h-full rounded-2xl border border-[#dfe8f2] bg-white p-4 text-left hover:border-navy-300 transition active:scale-[0.99]">
                    <span className="flex items-center gap-3">
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-2 text-xs font-bold text-navy-500"><span className="size-2 rounded-full" style={{ background: th.color }} aria-hidden />{r.rank !== null && !list?.noMatch ? (r.tie ? `同着${r.rank}位` : `${r.rank}位`) : ''}</span>
                        <span className="block mt-0.5 font-bold text-navy-900 leading-snug">{r.name}</span>
                      </span>
                      {r.score !== null && <span className="shrink-0 text-3xl font-bold tabular-nums leading-none text-navy-900">{r.score}<span className="text-sm text-navy-500 font-medium">%</span></span>}
                      <ChevronRight size={18} className="text-navy-400 shrink-0 lg:hidden" />
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      <h2 className="mt-8 text-xl font-bold text-navy-900">ほかにできること</h2>
      {!editing ? (
        <>
          <div className="mt-3 grid grid-cols-1 lg:grid-cols-3 gap-2.5">
            {visible.map(({ id }) => {
              const f = HOME_FEATURES[id]
              return (
                <button key={id} type="button" onClick={() => onFeature(id)}
                  className="w-full min-h-16 rounded-2xl border border-navy-100 bg-white px-4 py-3 flex items-center gap-3 text-left hover:bg-navy-50 transition active:scale-[0.99]">
                  <span className="size-11 rounded-xl bg-navy-50 text-navy-700 flex items-center justify-center shrink-0">{f.icon}</span>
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
  const needRows = screen === 'list' || screen === 'result' || (screen === 'home' && !me?.state.skipped) || (screen === 'detail' && list === null)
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

  const finishQuiz = async (override?: (number | null)[]) => {
    const ans = override ?? draftAnswers
    if (ans.some((a) => a === null)) return
    setSubmitting(true)
    try {
      await flush()
      const m = await api.saveDiagnosis({ answers: ans as number[] })
      // 結果画面を見せる前に業界データも取っておく（演出→結果の順にし、結果が先に見えないようにする）
      let r: IndustryList | null = null
      try { r = await api.getIndustries() } catch { r = null }
      setMe(m); setLocalAxes(null); setList(r)
      revealPending = true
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
    bottomAction = <Btn className="flex-1 lg:hidden text-lg min-h-14" disabled={submitting} onClick={() => void finishQuiz()}>{submitting ? '保存しています…' : '診断結果を見る'}<ArrowRight size={20} /></Btn>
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
        <div className="mx-auto w-full max-w-[430px] sm:max-w-[600px] md:max-w-[720px] lg:max-w-none min-h-dvh bg-white flex flex-col items-center justify-center px-6 text-center">
          <div className="size-14 rounded-full bg-blue-600 text-white flex items-center justify-center"><Compass size={30} strokeWidth={1.75} /></div>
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
        <div className={`mx-auto w-full min-h-dvh bg-white flex sm:shadow-xl sm:shadow-navy-900/5 max-w-[430px] sm:max-w-[600px] md:max-w-[720px] lg:max-w-none`}>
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
                  onAnswer={(i, v) => {
                    const n = [...draftAnswers]; n[i] = v
                    setDraftAnswers(n)
                    if (i === n.length - 1 && n.every((x) => x !== null)) void finishQuiz(n) // 最後の1問に答えたら、そのまま結果へ
                    else setQuizIndex(i + 1)
                  }}
                  onBack={() => (quizIndex === 0 ? go(me?.state.diagnosed ? 'home' : 'welcome') : setQuizIndex(quizIndex - 1))}
                  onImport={() => setToast('この機能は準備中です')} onSkip={() => void skipDiagnosis()} onFinish={() => void finishQuiz()} submitting={submitting} />
              )}
              {screen === 'result' && me && axes && (
                <ResultScreen meta={meta} me={me} axes={axes} rows={list} mode={list?.dataMode ?? meta.dataMode}
                  onFit={() => { setLocalAxes(null); patchLocal({ feedback: 'fit', adjusted: null }); void save({ adjusted: null, feedback: 'fit' }) }}
                  onAdjust={() => { setLocalAxes(me.axes); patchLocal({ feedback: 'adjust' }); void save({ adjusted: me.axes, feedback: 'adjust' }) }}
                  onSlide={(a) => { setLocalAxes(a); schedule('adjusted', { adjusted: a }) }}
                  onReset={() => { setLocalAxes(me.computedAxes); schedule('adjusted', { adjusted: me.computedAxes }) }} />
              )}
              {screen === 'home' && me && (
                <HomeScreen me={me} list={list} onOpen={openIndustry} nextAction={{ text: nextAction.text, onClick: () => (nextAction.target === 'quiz' ? startQuiz() : go('list')) }}
                  onFeature={onFeature} onSeeResult={() => go('result')} setItems={(home) => { patchLocal({ home }); schedule('home', { home }) }} />
              )}
              {screen === 'list' && me && <ListScreen list={list} axes={me.axes} skipped={skipped} failed={listFailed} onOpen={openIndustry} onDiagnose={startQuiz} onRetry={() => setListTry((n) => n + 1)} />}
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
                <div className={`px-4 pt-2.5 lg:px-6 bg-white/95 backdrop-blur border-t border-navy-100 ${screen === 'quiz' ? 'lg:hidden' : ''} ${showNav ? 'pb-2.5' : 'pb-[calc(10px+env(safe-area-inset-bottom))]'}`}>
                  <div className="flex gap-2 lg:justify-end">{bottomAction}</div>
                </div>
              )}
              <p className="bg-navy-50 text-xs text-navy-500 text-center py-1 border-t border-navy-100">出典: 金融庁 EDINET（上場企業の有価証券報告書）</p>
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
