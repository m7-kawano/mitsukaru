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
import { ArrowRight, Building2, ChevronLeft, ChevronRight, Compass, House, RefreshCw, Settings, WifiOff, X } from 'lucide-react'
import {
  api, ApiError,
  type Axes, type AxisKey, type DataMode, type FeatureId, type HomeItem, type IndustryDetail as IndustryDetailData, type IndustryList, type Me, type Meta, type SizePref,
} from './api'
import {
  AppHeader, AskChip, Btn, Card, Chip, Disclosure, ErrorState, Section, Sheet, Sidebar, Skeleton, TermContext, Term, GLOSSARY, type NavItem, type TermKey,
} from './ui'
import { fmtMetric, METRIC_SUB, TrendChart, ValueMap } from './charts'
import { AskAI } from './ask'
import { QuizProgress } from './motion'
import { beginReveal, isRevealActive } from './reveal'
import { isOpeningActive } from './opening'
import { MitsukaruLogo } from './logo'
import { DebugPanel, readDebug, setDebug } from './debug'
import { computeHighlights, type Highlight } from './home'
import { readStage2, Stage2Ads } from './stage2'
import { CONSULT_QUESTION, pointText, reasonLine, youNotes, type YouNotes } from './reason'
import { SizeCard, SizeFitLine, SizePrefChips, SizeTag } from './size'
import { buildInsight, fitMark, industryTheme, INDUSTRY_ORDER, personType, ScoreGauge, topAnswers } from './insight'

// =====================================================================
// 定数
// =====================================================================
type Screen = 'welcome' | 'quiz' | 'result' | 'home' | 'list' | 'detail' | 'settings'

const SCREEN_TITLE: Record<Screen, string> = {
  welcome: '', quiz: '', result: '診断結果', home: 'ホーム', list: '合いそうな業界', detail: '業界紹介', settings: '設定',
}
/** 出典は、どの画面でも最下部のフッター1箇所だけに出す（画面の中には重ねて書かない） */
const SOURCE_FOOTER = '出典: 金融庁 EDINET（上場企業の有価証券報告書）'
/** 一覧カードの一言（EDINETの集計から言える特徴を短く） */
const SHORT_FEATURE: Record<string, string> = {
  it_consulting: '成長率・採用の伸びが6業界トップ',
  it_web_saas: '伸びは速い。会社ごとの差が大きい',
  it_infra: '利益率が6業界でいちばん高い',
  it_sier: '業績のブレが小さく、バランス型',
  entertainment: '財務が安定。少人数で大きな売上',
  game: '財務の体力は最高。ただし波が激しい',
}

/** データがDBでないときの、フッターに添える一言 */
function dataModeNote(mode?: DataMode): string {
  if (mode === 'snapshot') return '（保存済みのデータを表示しています）'
  if (mode === 'provisional') return '（概算値を表示しています。DBにつながると本来の数字に切り替わります）'
  return ''
}
/** 相性1位の業界（同率1位は全部）。地図で常にラベルを出す対象 */
const topIds = (l: IndustryList | null) => (l && !l.noMatch ? l.items.filter((i) => i.rank === 1).map((i) => i.id) : [])

// ---- はじめの画面 -------------------------------------------------------
// 背景：大気光（CSS）＋2軸クロスヘア（CSS）＋3重の軌道と6業界ノード（SVG）＋ガラスのしずく。スタイルは index.css の「ウェルカム画面の背景」
const ORBITS = [
  { r: 190, line: '', nodes: [{ a: 20, c: '#1464C9' }, { a: 200, c: '#2EB4F0' }] },
  { r: 300, line: '3 7', nodes: [{ a: 110, c: '#2EB4F0' }, { a: 290, c: '#1464C9' }] },
  { r: 420, line: '', nodes: [{ a: 65, c: '#1464C9' }, { a: 245, c: '#2EB4F0' }] },
] as const

function WelcomeBackdrop() {
  return (
    <div className="wf-bg" aria-hidden="true">
      <div className="wf-cross" />
      <svg className="wf-orbits" viewBox="0 0 1000 1000">
        {ORBITS.map((o, i) => (
          <g key={o.r} className={`wf-orbit wf-orbit-${i + 1}`}>
            <circle cx="500" cy="500" r={o.r} fill="none" stroke="rgba(20,100,201,.14)" strokeWidth="1" strokeDasharray={o.line || undefined} />
            {o.nodes.map((n) => {
              const rad = (n.a * Math.PI) / 180
              const x = 500 + o.r * Math.cos(rad), y = 500 + o.r * Math.sin(rad)
              return (
                <g key={n.a}>
                  <circle cx={x} cy={y} r="11" fill="none" stroke={n.c} strokeOpacity=".35" strokeWidth="1" />
                  <circle cx={x} cy={y} r="4.5" fill={n.c} />
                </g>
              )
            })}
          </g>
        ))}
      </svg>
      {[1, 2, 3, 4, 5].map((n) => <i key={n} className={`wf-drop wf-drop-${n}`} />)}
    </div>
  )
}

function WelcomeScreen({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="relative overflow-hidden flex-1 flex flex-col px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:pt-16 md:py-8">
      <WelcomeBackdrop />
      {/* スマホ：ロゴは上・ボタンは下（親指の位置）。PC（md〜）：ロゴとボタンを画面中央のひとまとまりにする */}
      <div className="relative z-10 flex-1 flex flex-col w-full max-w-md mx-auto md:justify-center">
        <div className="flex-1 md:flex-none flex flex-col items-center justify-center text-center">
          <h1><MitsukaruLogo once="welcome" layout="stack" badge iconSize={34} textClass="text-4xl !text-navy-900" /></h1>
          <p className="text-xl md:text-2xl font-bold text-navy-800 mt-4 leading-relaxed">合う業界、数字で見つける。</p>
        </div>
        <Btn onClick={onStart} className="w-full text-lg min-h-14 mt-8 md:mt-10">診断する<ArrowRight size={20} /></Btn>
        <p className="mt-2 text-xs text-navy-500 text-center">8問・約1分</p>
        <Btn variant="ghost" onClick={onSkip} className="w-full mt-1">一覧から見る</Btn>
      </div>
    </div>
  )
}

// ---- 価値観診断 ---------------------------------------------------------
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
  const flashTimer = useRef<number | undefined>(undefined)
  const finishing = flash !== null && index === total - 1 // 最後の問いに答えた瞬間：進行バーを100%へ

  const choose = (v: number) => {
    if (flash !== null || isRevealActive() || props.submitting) return // 連打で2問分進まないように
    setFlash(v)
    // 最後の問いは待たずに発表演出へ（0.15秒以内に青い流体を動かす）
    flashTimer.current = window.setTimeout(() => { flashTimer.current = undefined; setFlash(null); onAnswer(index, v) }, index === total - 1 ? 90 : 220)
  }
  const clearFlash = () => { window.clearTimeout(flashTimer.current); flashTimer.current = undefined }
  useEffect(() => clearFlash, []) // eslint-disable-line react-hooks/exhaustive-deps
  const goBack = () => { clearFlash(); setFlash(null); onBack() }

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
        <button type="button" onClick={goBack} className="size-11 -ml-2 inline-flex items-center justify-center rounded-full hover:bg-navy-50" aria-label="戻る"><ChevronLeft size={24} /></button>
        <QuizProgress fast={finishing} ratio={(isPrefs || props.submitting || finishing ? total : Math.min(index, total)) / total} now={isPrefs || props.submitting || finishing ? total : index} total={total} valuetext={isPrefs ? 'すべて回答済み' : `${step}/${total}問目`} />
        <span className="text-sm font-bold text-navy-700 w-12 text-right tabular-nums">{isPrefs ? '最後' : `${step} / ${total}`}</span>
      </div>

      {!isPrefs ? (
        <>
          {/* 質問の行数が違っても回答ボタンの位置が動かないよう、PCでは3行ぶんの高さを確保して上から並べる */}
          <div className="pt-8 lg:min-h-[11.5rem]">
            <h2 className="text-2xl lg:text-3xl font-bold leading-snug text-navy-900">{meta.questions[index].text}</h2>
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
                </button>
              )
            })}
          </div>
          <div className="mt-2 flex items-center justify-between min-h-11">
            {index > 0 ? (
              <button type="button" onClick={goBack} className="min-h-11 -ml-1 px-1 text-sm font-bold text-navy-600 inline-flex items-center hover:text-navy-900">
                <ChevronLeft size={18} />戻る
              </button>
            ) : <span />}
          </div>
          {index > 0 && <div className="mt-1 pt-2 border-t border-transparent min-h-[6.2rem]" aria-hidden />}{/* 1問目の追加リンクと同じ高さ。質問ごとに回答ボタンの位置が動かないように */}
          {index === 0 && (
            <div className="mt-1 pt-2 border-t border-navy-100 flex flex-wrap gap-x-5 min-h-[6.2rem] content-start">
              <button type="button" onClick={props.onSkip} className="min-h-11 text-sm font-bold text-navy-600 inline-flex items-center hover:underline">
                診断をスキップ
              </button>
            </div>
          )}
        </>
      ) : (
        <>
          <h2 className="mt-6 lg:mt-24 text-2xl lg:text-4xl lg:text-center font-bold text-navy-900">結果をまとめています</h2>
          {/* PCでは、質問と同じ中央の列にボタンを置く（スマホは画面下の固定ボタン） */}
          <Btn className="hidden lg:inline-flex mt-8 lg:mt-10 self-center px-12 text-lg min-h-14" disabled={props.submitting} onClick={props.onFinish}>{props.submitting ? '保存しています…' : '結果を見る'}<ArrowRight size={20} /></Btn>
        </>
      )}
    </div>
  )
}

// ---- 診断結果 -----------------------------------------------------------
function ResultScreen({ meta, me, axes, rows, onFit, onAdjust, onSlide, onReset, onOpen, onConsult }: {
  meta: Meta; me: Me; axes: Axes; rows: IndustryList | null; onOpen: (id: string) => void; onConsult: (id: string) => void
  onFit: () => void; onAdjust: () => void; onSlide: (a: Axes) => void; onReset: () => void
}) {
  const label = (k: AxisKey) => meta.axes.find((a) => a.key === k)!.label
  const feedback = me.state.feedback
  const level = (v: number) => (v >= 4 ? '高め' : v <= 2 ? '低め' : '真ん中')
  const type = personType(axes)
  const effects = topAnswers(meta, me.state.answers)
  // 診断の値から動かしたあいだは、元の回答タグ（その値の理由）が合わなくなるので隠し、手動調整中とだけ示す
  const manual = axes.stability !== me.computedAxes.stability || axes.growth !== me.computedAxes.growth
  // おすすめ理由の1行：上位3業界の数字（EDINET中央値）を取ってきて、あなたの回答（調整中は調整後の値）と結ぶ
  const notes = youNotes(axes, effects, manual)
  const topItems = rows && !rows.noMatch ? rows.items.slice(0, 3) : []
  const topKey = topItems.map((i) => i.id).join(',')
  const [det, setDet] = useState<Record<string, IndustryDetailData>>({})
  useEffect(() => {
    let alive = true
    topItems.forEach((i) => { api.getIndustry(i.id).then((d) => { if (alive) setDet((m) => ({ ...m, [i.id]: d })) }).catch(() => undefined) })
    return () => { alive = false }
  }, [topKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="px-5 pt-5 pb-24 lg:px-8 lg:pt-8">
      <header className="pb-6 border-b border-[#E2EBF5]">
        <h2 className="text-3xl lg:text-4xl font-bold text-navy-900 leading-tight">{type.name}</h2>
        <p className="mt-2 text-navy-700 leading-relaxed">{type.comment}</p>
        {manual ? (
          <p className="mt-3"><span className="inline-block text-sm font-bold text-blue-700 bg-blue-50 rounded-full px-3 py-1 tabular-nums">手動調整中（{label('stability')} {axes.stability} / {label('growth')} {axes.growth}）</span></p>
        ) : effects.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {effects.map((e) => (
              <li key={e.label} className="text-sm font-medium text-blue-700 bg-blue-50 rounded-full px-3 py-1">{e.label}：<b>{e.value}</b></li>
            ))}
          </ul>
        )}
      </header>
      <div className="mt-6 lg:grid lg:grid-cols-2 lg:gap-12 lg:items-start">
        <div className="max-w-md mx-auto w-full">
          {rows ? <ValueMap points={rows.items} you={axes} activeId={topIds(rows)} /> : <div className="h-64"><Skeleton lines={6} /></div>}
        </div>
        <div>
          <p className="text-navy-800">
            {label('stability')} <b>{axes.stability}</b>（{level(axes.stability)}）・{label('growth')} <b>{axes.growth}</b>（{level(axes.growth)}）
          </p>
          {me.clarity.level === 'low' && (
            <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{me.clarity.message}</p>
          )}

          {rows && !rows.noMatch && (
            <ul className="mt-4 divide-y divide-[#E2EBF5] border-y border-[#E2EBF5]" aria-label="相性の高い業界">
              {rows.items.slice(0, 3).map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => onOpen(x.id)} className="group w-full min-h-14 px-1 flex items-center gap-3 text-left cursor-pointer hover:bg-[#EFF6FF] transition-colors">
                    <span className="size-2 rounded-full shrink-0" style={{ background: industryTheme(x.id).color }} aria-hidden />
                    <span className="flex-1 min-w-0 py-2.5">
                      <span className="block font-bold text-navy-900">{x.name}</span>
                      {det[x.id] && <span className="mt-0.5 block text-xs leading-snug text-[#5A6B82]">{reasonLine(det[x.id], axes, notes)}</span>}
                    </span>
                    {x.score !== null && <span className="text-xl font-bold tabular-nums text-blue-600">{x.score}<span className="text-xs text-navy-500">%</span></span>}
                    <ChevronRight size={18} className="text-blue-600 transition-transform group-hover:translate-x-[3px]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {rows && !rows.noMatch && rows.items.length > 0 && (
            <button type="button" onClick={() => onConsult(rows.items[0].id)} className="mt-2 min-h-11 px-1 text-sm font-bold text-[#1464C9] hover:underline inline-flex items-center">
              1位の業界が自分に合う理由をAIに相談する →
            </button>
          )}

          <div className="mt-6">
            <p className="font-bold text-navy-900">しっくりきますか？</p>
            <div className="grid grid-cols-2 gap-2 mt-2">
              <Btn variant={feedback === 'fit' ? 'primary' : 'secondary'} ariaPressed={feedback === 'fit'} onClick={onFit}>しっくりくる</Btn>
              <Btn variant={feedback === 'adjust' ? 'primary' : 'secondary'} ariaPressed={feedback === 'adjust'} onClick={onAdjust}>少し違う</Btn>
            </div>
            {feedback === 'adjust' && (
              <div className="mt-4 pt-4 border-t border-[#E2EBF5]">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-navy-800">調整する</p>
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
                <p className="text-xs text-navy-500">1＝重視しない／5＝重視する</p>
              </div>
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
  type Row = { label: string; hint?: string; cells: { text: string; sub?: string; v: number | null }[]; best: 'max' | 'closest' }
  const rows: Row[] = [
    { label: '相性', best: 'max', cells: items.map((i) => ({ text: i.score !== null ? `${i.score}%` : '—', v: i.score })) },
    { label: `安定性（希望${axes.stability}）`, best: 'closest', cells: items.map((i) => ({ text: `${i.stability.toFixed(1)} ${fitMark(i.stability - axes.stability)}`, v: -Math.abs(i.stability - axes.stability) })) },
    { label: `成長性（希望${axes.growth}）`, best: 'closest', cells: items.map((i) => ({ text: `${i.growth.toFixed(1)} ${fitMark(i.growth - axes.growth)}`, v: -Math.abs(i.growth - axes.growth) })) },
    ...([['自己資本比率', 'equity_ratio'], ['経常利益率', 'profit_margin'], ['売上の年平均成長率', 'cagr'], ['従業員数の年平均成長率', 'emp_cagr']] as const).map(([label, key]): Row => ({
      label, hint: METRIC_SUB[key], best: 'max', cells: items.map((i) => { const v = metric(i.id, key); return { text: fmtMetric('pct', v) ?? (det[i.id] ? '—' : '…'), v } }),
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
    <section className="mx-5 lg:mx-0 pt-9 border-t border-[#E2EBF5]">
      <h3 className="font-bold text-navy-900">上位3業界を並べて比べる</h3>
      {close && (
        <p className="mt-1 text-sm text-navy-800 leading-relaxed">相性の差は小さめ（{items[0].score}〜{items[2].score}%）。違いは数字で見る。</p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[20rem] text-sm border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="w-[28%]" />
              {items.map((i) => {
                const th = industryTheme(i.id)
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
                  <th scope="row" className="py-1.5 pr-2 text-left text-xs font-bold text-navy-600 border-t border-navy-100">
                    {row.label}{row.hint && <span className="block font-normal text-navy-500">{row.hint}</span>}
                  </th>
                  {row.cells.map((c, k) => (
                    <td key={k} className={`py-1.5 px-1 border-t border-navy-100 tabular-nums ${k === b ? 'font-bold text-blue-600 bg-[#EFF6FF]' : 'text-navy-700'}`}>
                      {c.text}{c.sub && <span className="block text-xs font-normal text-navy-500">{c.sub}</span>}
                    </td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-navy-500 leading-relaxed">青字は、その行でいちばん良い（安定性・成長性は希望にいちばん近い）業界。◎ 近い　○ やや近い　△ 離れている</p>
    </section>
  )
}

// ---- 業界の一覧 ---------------------------------------------------------
type SortKey = 'match' | 'all' | 'stability' | 'growth'

function ListScreen({ list, axes, skipped, failed, sizePref, onSizePref, onOpen, onDiagnose, onRetry }: {
  list: IndustryList | null; axes: Axes | null; skipped: boolean; failed: boolean; sizePref: SizePref | null; onSizePref: (v: SizePref | null) => void
  onOpen: (id: string) => void; onDiagnose: () => void; onRetry: () => void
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
  return (
    <div className="pt-4 pb-6 lg:px-6 lg:pt-6">
      <div className="px-5 lg:px-0">
        <h2 className="text-xl font-bold text-navy-900 lg:sr-only">合いそうな業界</h2>
      </div>
      {skipped && (
        <div className="mx-5 lg:mx-0 mt-3 rounded-2xl bg-white border border-[#dfe8f2] p-4 flex flex-col min-[400px]:flex-row min-[400px]:items-center gap-3">
          <p className="flex-1 text-sm text-navy-800">相性は、診断すると表示されます。</p>
          <Btn onClick={onDiagnose} className="shrink-0">診断する</Btn>
        </div>
      )}
      {list?.noMatch && !skipped && (
        <div className="mx-5 lg:mx-0 mt-3 rounded-2xl bg-amber-50 border border-amber-200 p-4" role="status">
          <p className="font-bold text-amber-900">志向に近い業界が見つかりませんでした</p>
          <p className="mt-1 text-sm text-amber-900 leading-relaxed">あなたの希望は、6業界のどれからも離れています。下の並びは「まだ近いほう」の目安です。希望を少し変えると、近い業界が見つかるかもしれません。</p>
          <Btn variant="secondary" onClick={onDiagnose} className="mt-2">診断をやり直す</Btn>
        </div>
      )}
      {list?.lowContrast && !list.noMatch && !skipped && (
        <p className="mx-5 lg:mx-0 mt-3 text-sm text-navy-700 bg-navy-50 rounded-xl px-3 py-2">6業界の相性は近い値です。下の表で違いを見てください。</p>
      )}


      {/* 並び替え：ワンタップで切り替え */}
      <div className="mt-3 px-5 lg:px-0 flex gap-2 overflow-x-auto no-scrollbar py-0.5" role="group" aria-label="並び替え">
        <Chip active={sort === 'match' && !skipped} onClick={() => (skipped ? onDiagnose() : setSort('match'))}>相性順</Chip>
        <Chip active={sort === 'stability'} onClick={() => setSort('stability')}>安定性</Chip>
        <Chip active={sort === 'growth'} onClick={() => setSort('growth')}>成長性</Chip>
      </div>

      {/* 規模の希望。順位は変えず、各カードに「希望の規模の会社が多いか」を出す */}
      {list?.items.some((r) => r.size) && (
        <div className="mt-3 px-5 lg:px-0">
          <p className="text-xs font-bold text-navy-600">会社の規模の希望（順位は変わりません）</p>
          <div className="mt-1.5"><SizePrefChips value={sizePref} onChange={onSizePref} /></div>
        </div>
      )}

      {failed && rows === null ? <ErrorState onRetry={onRetry} /> : (
      <ul className="mt-3 px-5 lg:px-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4" aria-busy={rows === null} aria-label="業界の一覧">
        {rows === null && [0, 1, 2].map((i) => <li key={i}><Card className="p-4"><Skeleton lines={4} /></Card></li>)}
        {rows?.map((r) => {
          const th = industryTheme(r.id)
          const best = r.rank === 1 && r.score !== null && !list?.noMatch
          return (
          <li key={r.id}>
            {/* カード全体をタップできる。見出しの中のボタンが「リンク」になるので、読み上げでも業界名で探せる */}
            <Card className={`group relative h-full p-5 transition focus-within:ring-2 focus-within:ring-blue-600 hover:!border-[#93C0F5] ${best ? '!bg-[#f2f8ff] !border-[#bdd8fa]' : ''}`}>
              <div className="flex items-start gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-navy-500 flex items-center gap-2 flex-wrap">
                    <span className="size-2 rounded-full" style={{ background: th.color }} aria-hidden />
                    {r.rank !== null && !list?.noMatch ? <span className={best ? 'text-blue-700' : ''}>{r.tie ? `同着${r.rank}位` : `${r.rank}位`}</span> : null}
                    <SizeTag size={r.size} />
                  </p>
                  <h3 className="mt-1 text-xl font-bold text-navy-900 leading-snug">
                    <button type="button" onClick={() => onOpen(r.id)} className="text-left after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none">{r.name}</button>
                  </h3>
                </div>
                {r.score !== null && (
                  <p className="shrink-0 text-right text-4xl font-bold tabular-nums leading-none text-navy-900">{r.score}<span className="text-base text-navy-500 font-medium">%</span></p>
                )}
              </div>
              <p className="mt-3 text-[15px] text-navy-800 leading-relaxed">{SHORT_FEATURE[r.id] ?? r.feature}</p>
              <div className="mt-4 grid grid-cols-2 gap-4">
                <ScoreGauge label="安定性" value={r.stability} color="#1464c9" />
                <ScoreGauge label="成長性" value={r.growth} color="#2eb4f0" />
              </div>
              <SizeFitLine size={r.size} pref={sizePref} />
              <p className="mt-3 text-sm font-semibold text-blue-600 inline-flex items-center" aria-hidden>業界紹介を見る<ChevronRight size={18} className="transition-transform group-hover:translate-x-[3px]" /></p>
            </Card>
          </li>
        )})}
      </ul>
      )}

      {/* 6業界を先に見せ、細かく比べたい人向けの表は下に置く */}
      {!skipped && !list?.noMatch && axes && list && list.items.length >= 3 && <div className="mt-9"><CompareTop3 items={list.items.slice(0, 3)} axes={axes} onOpen={onOpen} /></div>}
    </div>
  )
}

// ---- 業界紹介 -----------------------------------------------------------
/** 読み込み中の骨組み。本番と同じ「見出し → 質問の箱 → 2カラム」の形にして、表示が切り替わるときのガタつきを抑える */
function DetailSkeleton() {
  return (
    <div className="px-5 pt-5 pb-8 lg:px-8 lg:pt-8" aria-busy>
      <div className="flex items-start gap-3">
        <div className="shimmer flex-1 h-10 rounded bg-navy-100 max-w-xs" aria-hidden />
        <div className="shimmer w-20 h-14 rounded bg-navy-100" aria-hidden />
      </div>
      <div className="mt-5"><Skeleton lines={3} /></div>
      <div className="mt-8 rounded-2xl border border-[#d0e4fa] bg-[#f2f8ff] p-4"><Skeleton lines={4} /></div>
      <div className="lg:grid lg:grid-cols-2 lg:gap-x-12 lg:items-start">
        {[[5, 6], [4, 7]].map((col, i) => (
          <div key={i}>{col.map((n, k) => <Section key={k}><Skeleton lines={n} /></Section>)}</div>
        ))}
      </div>
    </div>
  )
}

/** 業界紹介の末尾に置く、前後の業界への移動（画面に固定せず、ページの最後に静かに置く） */
function IndustryPager({ prev, next, onOpen }: { prev?: { id: string; name: string }; next?: { id: string; name: string }; onOpen: (id: string) => void }) {
  if (!prev && !next) return null
  const btn = 'group min-h-14 px-[18px] py-3 rounded-[10px] border border-[#C8DCF5] bg-white transition-colors hover:bg-blue-50 hover:border-blue-600 lg:min-w-[200px]'
  const name = 'block font-semibold text-blue-600 leading-snug'
  const slide = 'inline-block transition-transform'
  return (
    <nav className="mt-12 pt-5 border-t border-[#E2EBF5] grid grid-cols-2 gap-3 lg:flex lg:justify-between" aria-label="前後の業界">
      {prev ? (
        <button type="button" onClick={() => onOpen(prev.id)} className={`${btn} text-left`}>
          <span className="block text-xs text-navy-500">前の業界</span>
          <span className={name}><span aria-hidden className={`${slide} group-hover:-translate-x-[3px]`}>←</span> {prev.name}</span>
        </button>
      ) : <span />}
      {next ? (
        <button type="button" onClick={() => onOpen(next.id)} className={`${btn} text-right`}>
          <span className="block text-xs text-navy-500">次の業界</span>
          <span className={name}>{next.name} <span aria-hidden className={`${slide} group-hover:translate-x-[3px]`}>→</span></span>
        </button>
      ) : <span />}
    </nav>
  )
}

function DetailScreen({ industryId, reloadKey, skipped, you, notes, points, sizePref, onSizePref, onError, onDiagnose, autoQuestion, onAutoSent, prev, next, onOpen }: {
  sizePref: SizePref | null; onSizePref: (v: SizePref | null) => void
  autoQuestion?: string | null; onAutoSent?: () => void
  industryId: string; reloadKey: string; skipped: boolean; you: Axes | null; notes: YouNotes | null
  points: { id: string; name: string; stability: number; growth: number }[]; onError: (e: unknown) => void; onDiagnose: () => void
  prev?: { id: string; name: string }; next?: { id: string; name: string }; onOpen: (id: string) => void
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
  if (!d) return <DetailSkeleton />
  const m = d.match
  const hasMetrics = d.metrics.length > 0
  const insight = m && !skipped && you ? buildInsight(d, you) : null
  const n = d.companyCount
  // 合う点／ズレる点：スコア比較に、根拠になるEDINET実数を1つ添える
  const pts = insight && notes && you ? (['stability', 'growth'] as const).map((k) => (pointText(d, k, you, notes))) : insight?.points.map((x) => ({ label: x.label, ok: x.ok, state: x.ok ? '希望に近い' : 'やや差あり', text: x.text }))
  // 診断済みなら、最初の質問チップは「私にこの業界が合う理由と注意点は？」
  const starters = m && !skipped ? [CONSULT_QUESTION, ...d.ask.starters.slice(0, 2)] : d.ask.starters
  // 長い注釈は、規模感セクションの末尾のアコーディオンにまとめる
  const guide = (
    <Disclosure summary={`集計対象・データの見方${n !== null ? `（${n}社）` : ''}`}>
      {d.definition && <p>{d.definition}</p>}
      {n !== null && <p>上場している{n}社の有価証券報告書をもとにした集計です。非上場や小規模な会社は含まれず、この数字と違うことがあります。</p>}
      <p>中央値は、会社を数字の小さい順に並べたときの真ん中の値。25〜75%は、真ん中の半分の会社が入る範囲です。</p>
      {d.size && <p>規模感は従業員数{d.size.employees.n !== null && `（${d.size.employees.n}社）`}をもとにしています。資本金は規模の目安にならないため使っていません。</p>}
    </Disclosure>
  )
  return (
    <div className="px-5 pt-5 pb-8 lg:px-8 lg:pt-8">
      {/* ① 業界名と、どんな業界か（コンパクトに） */}
      <div className="flex items-start gap-3">
        <h2 className="flex-1 text-3xl lg:text-4xl font-bold text-navy-900 leading-snug">{d.name}</h2>
        {m && (
          <div className="text-right shrink-0">
            <p className="text-xs font-bold text-navy-500"><Term k="相性スコア">相性</Term></p>
            <p className="text-5xl lg:text-6xl font-bold tabular-nums leading-none text-navy-900">{m.score}<span className="text-xl text-navy-500 font-medium">%</span></p>
          </div>
        )}
      </div>
      {pts && pts.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1">
          {pts.map((pt) => (
            <li key={pt.label} className="text-sm text-navy-700">
              <b className={pt.ok ? 'text-[#1464C9]' : 'text-[#5A6B82]'}>{pt.label}</b>　<span className={pt.ok ? 'text-[#1464C9]' : 'text-[#5A6B82]'}>{pt.state}</span> — {pt.text}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-5 text-xs font-bold text-navy-500">どんな業界？</p>
      <p className="mt-1 text-navy-800 leading-relaxed whitespace-pre-line lg:max-w-3xl">{d.summary}</p>

      {/* ② 気になることを聞く：操作する場所なので、ここだけ箱にする */}
      <AskAI key={d.id} industryId={d.id} industryName={d.name} companyCount={d.companyCount} starters={starters} autoQuestion={autoQuestion} onAutoSent={onAutoSent} />

      {/* ③ 数字と根拠：箱にせず、余白と細い線で区切る。左右の高さがそろうように振り分ける */}
      <div className="lg:grid lg:grid-cols-2 lg:gap-x-12 lg:items-start">
        <div>
          {/* 解説文が「安定性スコア」「成長性スコア」という言葉を使うので、この2つを必ず併記する */}
          <Section title="スコア（1〜5）">
            <div className="mt-3 grid grid-cols-2 gap-3">
              {([['安定性スコア', d.stability, d.stabilityN], ['成長性スコア', d.growth, d.growthN]] as const).map(([label, v, cnt]) => (
                <div key={label} className="rounded-xl bg-navy-50 p-3">
                  <p className="text-xs font-bold text-navy-600"><Term k={label}>{label}</Term></p>
                  <p className="text-3xl font-bold text-navy-900 tabular-nums leading-tight">{v.toFixed(2)}</p>
                  {cnt !== null && <p className="text-xs text-navy-500">{cnt}社から算出</p>}
                </div>
              ))}
            </div>
            {d.dataMode === 'provisional' && <p className="mt-2 text-xs text-amber-800">※いまは概算値です。DBにつながると、実際の集計値に切り替わります。</p>}
            <div className="mt-4 max-w-sm mx-auto"><ValueMap points={points} you={skipped ? null : you} activeId={d.id} /></div>
          </Section>
          <Section title="推移"><TrendChart trend={d.trend} /></Section>
          {(d.fit || d.caution) && (
            <Section>
              {d.fit && <><h3 className="font-bold text-navy-900">向いている人</h3><p className="mt-1.5 text-navy-800 leading-relaxed">{d.fit}</p></>}
              {d.caution && <><h3 className={`${d.fit ? 'mt-5 ' : ''}font-bold text-navy-900`}>注意したいこと</h3><p className="mt-1.5 text-navy-800 leading-relaxed">{d.caution}</p></>}
            </Section>
          )}
        </div>
        <div>
          <SizeCard size={d.size} pref={sizePref} onPref={onSizePref}>{guide}</SizeCard>
          {!d.size && <Section>{guide}</Section>}
          {readStage2() === '1' && <Stage2Ads pref={sizePref} />}

          {skipped && (
            <Section>
              <p className="text-sm text-navy-800">診断すると、希望との差が見られます。</p>
              <Btn className="mt-3 w-full" onClick={onDiagnose}>診断する</Btn>
            </Section>
          )}
          <Section title="業界の数字">
            {hasMetrics ? (
              <>
                <p className="mt-1 text-xs text-navy-600"><Term k="中央値">中央値</Term>と、<Term k="四分位">25〜75%</Term>の範囲</p>
                <dl className="mt-2 divide-y divide-navy-100">
                  {d.metrics.map((x) => {
                    const med = fmtMetric(x.unit, x.median)
                    const lo = fmtMetric(x.unit, x.p25), hi = fmtMetric(x.unit, x.p75)
                    const sub = METRIC_SUB[x.key]
                    return (
                      <div key={x.key} className="py-2 flex items-center justify-between gap-2">
                        <dt className="text-sm text-navy-700">
                          {x.key === 'profit_margin' ? <Term k="経常利益率">{x.label}</Term> : x.key === 'equity_ratio' ? <Term k="自己資本比率">{x.label}</Term> : x.label}
                          {sub && <span className="block text-xs text-navy-500">{sub}</span>}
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
          </Section>
        </div>
      </div>

      <p className="mt-9 text-xs text-navy-500 leading-relaxed">{d.referenceNote}</p>
      <IndustryPager prev={prev} next={next} onOpen={onOpen} />
    </div>
  )
}

// ---- ホーム -------------------------------------------------------------
function HighlightCard({ highlights, onOpen, loading }: { highlights: Highlight[]; onOpen: (id: string) => void; loading: boolean }) {
  return (
    <Section title="EDINETデータで見る6業界の傾向">
      <ul className="mt-2 divide-y divide-navy-100" aria-busy={loading}>
        {loading && [0, 1, 2].map((i) => <li key={i} className="py-3"><Skeleton lines={2} /></li>)}
        {highlights.map((h) => (
          <li key={h.key}>
            <button type="button" onClick={() => onOpen(h.industryId)} className="w-full min-h-14 py-3 flex items-center gap-3 text-left hover:bg-blue-50/50 rounded-lg -mx-2 px-2 transition">
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-bold text-navy-500">{h.label}</span>
                <span className="block font-bold text-navy-900 leading-snug">{h.industryName}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="text-2xl font-bold tabular-nums text-blue-600 leading-none">{h.value}</span>
                {h.note && <span className="block text-xs text-navy-500 tabular-nums">{h.note}</span>}
              </span>
              <ChevronRight size={16} className="shrink-0 text-navy-300" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Section>
  )
}

function HomeScreen({ me, meta, list, nextAction, onFeature, onSeeResult, onOpen, onAsk }: {
  me: Me; meta: Meta; list: IndustryList | null; setItems: (v: HomeItem[]) => void
  nextAction: { text: string; onClick: () => void }; onFeature: (id: FeatureId) => void; onSeeResult: () => void
  onOpen: (id: string) => void; onAsk: (id: string, q: string) => void
}) {
  const skipped = me.state.skipped
  const top3 = list?.items.slice(0, 3) ?? null
  const type = personType(me.axes)
  const effects = topAnswers(meta, me.state.answers).slice(0, 2)
  // 業界の数字（中央値）は業界詳細API（LLMは呼ばない）から。取れなければ、一覧の2項目だけ出す
  const [details, setDetails] = useState<IndustryDetailData[] | null>(null)
  useEffect(() => {
    let alive = true
    Promise.all(INDUSTRY_ORDER.map((id) => api.getIndustry(id))).then((r) => { if (alive) setDetails(r) }).catch(() => { /* 2項目だけ表示 */ })
    return () => { alive = false }
  }, [])
  const highlights = useMemo(() => (list ? computeHighlights(list.items, details) : []), [list, details])
  const highlightLoading = !list
  const hasMatch = !skipped && !!list && !list.noMatch
  const asks = hasMatch && top3 ? [
    { r: top3[0], q: `${top3[0]?.name}は伸びている？` },
    { r: top3[1], q: `${top3[1]?.name}は安定して働ける？` },
    { r: top3[2], q: `${top3[2]?.name}はどんな人に向いている？` },
  ].filter((x) => x.r) : []
  const mapPoints = list?.items ?? []

  return (
    <div className="px-5 pt-4 pb-8 lg:px-8 lg:pt-8">
      {skipped ? (
        <section className="relative isolate overflow-hidden rounded-3xl bg-[#f2f8ff] border border-[#d0e4fa] p-6 lg:p-10">
          <span className="pointer-events-none -z-10 absolute -right-16 -top-16 size-56 rounded-full bg-sky-500/15" aria-hidden />
          <h2 className="text-3xl lg:text-5xl font-bold text-navy-900 leading-tight">合う業界、<br />数字で見つける。</h2>
          <Btn className="mt-6 px-8" onClick={nextAction.onClick}>診断する</Btn>
          <p className="mt-2 text-xs text-navy-500">8問・約1分</p>
          <button type="button" onClick={() => onFeature('match')} className="mt-2 min-h-11 text-sm font-bold text-navy-600 hover:underline block">一覧から見る</button>
        </section>
      ) : (
        <section className="relative isolate overflow-hidden rounded-3xl bg-[#f2f8ff] border border-[#d0e4fa] p-6 lg:p-10">
          <span className="pointer-events-none -z-10 absolute -right-16 -top-16 size-56 rounded-full bg-sky-500/15" aria-hidden />
          <span className="pointer-events-none -z-10 absolute right-24 -bottom-20 size-40 rounded-full bg-blue-600/10" aria-hidden />
          <div className="lg:flex lg:items-end lg:justify-between lg:gap-8">
            <div className="min-w-0">
              <button type="button" onClick={onSeeResult} className="text-left block">
                <span className="block text-3xl lg:text-5xl font-bold text-navy-900 leading-snug">{type.name}</span>
              </button>
              <p className="mt-2 text-navy-700 leading-relaxed">{type.comment}</p>
              {/* 軸の点数（文字）と、効いた回答（タグ）は見た目を分ける */}
              <p className="mt-3 text-sm font-bold text-navy-800 tabular-nums">安定性 {me.axes.stability}　成長性 {me.axes.growth}</p>
              {effects.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="効いた回答">
                  {effects.map((e) => (
                    <li key={e.label} className="text-sm font-medium rounded-full px-3 py-1 bg-white text-[#0E4FA1]">{e.label}：<b>{e.value}</b></li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mt-4 lg:mt-0 shrink-0 flex flex-wrap items-center gap-x-5">
              <button type="button" onClick={nextAction.onClick} className="min-h-11 text-sm font-bold text-blue-700 hover:underline">業界一覧を見る →</button>
              <button type="button" onClick={() => onFeature('retake')} className="min-h-11 text-sm font-bold text-navy-600 hover:underline">もう一度診断する</button>
            </div>
          </div>
        </section>
      )}

      {!skipped && (
        <ul className="mt-4 grid gap-2.5 lg:grid-cols-3" aria-busy={top3 === null} aria-label="相性トップ3の業界">
          {top3 === null && [0, 1, 2].map((i) => <li key={i}><Card className="p-5"><Skeleton lines={3} /></Card></li>)}
          {top3?.map((r) => {
            const th = industryTheme(r.id)
            const best = r.rank === 1 && !list?.noMatch
            return (
              <li key={r.id}>
                <button type="button" onClick={() => onOpen(r.id)} aria-label={`${r.name}の業界紹介を開く`}
                  className={`group w-full h-full rounded-2xl border p-5 text-left transition duration-150 hover:-translate-y-0.5 hover:shadow-md hover:shadow-blue-900/10 hover:!border-[#93C0F5] active:translate-y-0 active:scale-[0.99] ${best ? 'bg-[#F2F8FF] border-[#BDD8FA]' : 'bg-white border-[#dfe8f2]'}`}>
                  {best && <span className="block mb-1.5 text-xs font-bold text-blue-700">いちばん近い</span>}
                  <span className="flex items-center gap-3">
                    <span className="size-2 rounded-full shrink-0" style={{ background: th.color }} aria-hidden />
                    <span className="flex-1 min-w-0 font-bold text-lg text-navy-900 leading-snug">{r.name}</span>
                    {r.score !== null && <span className="shrink-0 text-4xl font-bold tabular-nums leading-none text-blue-600">{r.score}<span className="text-sm text-navy-500 font-medium">%</span></span>}
                  </span>
                  <span className="mt-3 grid gap-1.5">
                    {([['安定性', r.stability, '#1464C9'], ['成長性', r.growth, '#2EB4F0']] as const).map(([label, v, color]) => (
                      <span key={label} className="flex items-center gap-2 text-xs text-navy-500">
                        <span className="w-10 shrink-0">{label}</span>
                        <span className="flex-1 h-1 rounded-full bg-navy-100 overflow-hidden" aria-hidden><span className="block h-full rounded-full" style={{ width: `${(v / 5) * 100}%`, background: color }} /></span>
                        <span className="w-7 text-right tabular-nums text-navy-700 font-bold">{v.toFixed(1)}</span>
                      </span>
                    ))}
                  </span>
                  <span className="mt-3 flex items-end justify-between gap-2">
                    <span className="text-sm text-navy-600 leading-snug">{SHORT_FEATURE[r.id] ?? r.feature}</span>
                    <span aria-hidden className="shrink-0 font-semibold text-blue-600 transition-transform group-hover:translate-x-[3px]">→</span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}

      <div className={`grid gap-x-12 ${skipped ? '' : 'lg:grid-cols-2'} lg:items-start`}>
        {!skipped && (
          <Section>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-bold text-navy-900">あなたの価値観マップ</h3>
              <button type="button" onClick={onSeeResult} className="min-h-11 -my-2 text-xs font-bold text-blue-700 hover:underline shrink-0">結果画面で微調整する →</button>
            </div>
            <div className="mt-1 max-w-md mx-auto w-full">
              {list ? <ValueMap points={mapPoints} you={me.axes} activeId={hasMatch ? topIds(list) : undefined} onSelect={onOpen} /> : <div className="h-64"><Skeleton lines={6} /></div>}
            </div>
            <p className="text-xs text-navy-500 text-center">点を押すと業界紹介へ</p>
          </Section>
        )}
        <HighlightCard highlights={highlights} onOpen={onOpen} loading={highlightLoading} />
      </div>

      {asks.length > 0 && (
        <Section title="気になる動向をAIに聞いてみる">
          <ul className="mt-3 flex flex-col lg:flex-row lg:flex-wrap gap-2">
            {asks.map(({ r, q }) => (
              <li key={r.id}><AskChip onClick={() => onAsk(r.id, q)}>{q}</AskChip></li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  )
}

// ---- 設定 ---------------------------------------------------------------
function SettingsScreen({ me, onDelete, onRetake }: { me: Me; onDelete: () => void; onRetake: () => void }) {
  return (
    <div className="px-5 pt-4 pb-6 lg:px-8 lg:pt-8 lg:grid lg:grid-cols-2 lg:gap-x-12 lg:items-start">
      <h2 className="text-xl font-bold text-navy-900 lg:sr-only">設定</h2>

      <div>
        <Section title="診断">
          <Btn variant="secondary" className="w-full mt-3" onClick={onRetake}>もう一度診断する</Btn>
        </Section>
      </div>

      <Section title="データとプライバシー">
        <ul className="mt-2 space-y-1.5 text-sm text-navy-700 leading-relaxed">
          <li>診断の回答と操作の状態を、ミツカルのサーバーに匿名で保存しています。名前やメールアドレスは保存しません。</li>
          <li>最後に使ってから{me.storage.retentionDays}日たつと自動で削除されます（今のままなら{me.storage.expiresOn}）。</li>
        </ul>
        <Btn variant="danger" className="w-full mt-4" onClick={onDelete}>入力したデータをすべて削除</Btn>
      </Section>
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
  /** ホームのAIチップから業界ページへ来たとき、質問を自動で送る */
  const [pendingAsk, setPendingAsk] = useState<{ id: string; q: string } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [modal, setModal] = useState<'delete' | null>(null)
  const [term, setTerm] = useState<TermKey | null>(null)
  const [netError, setNetError] = useState<string | null>(null)
  const [listFailed, setListFailed] = useState(false)
  const [listTry, setListTry] = useState(0)
  // 開発用のアニメーション再生パネル（?debug=1、または下の出典行を5回タップ）。通常は何も出さない
  const [debugOn, setDebugOn] = useState(readDebug)
  const [debugTick, setDebugTick] = useState(0)
  const tapRef = useRef<{ n: number; t: number }>({ n: 0, t: 0 })
  const tapFooter = () => {
    const now = Date.now(), c = tapRef.current
    c.n = now - c.t < 1500 ? c.n + 1 : 1; c.t = now
    if (c.n >= 5) { c.n = 0; const on = !debugOn; setDebug(on); setDebugOn(on) }
  }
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

  useEffect(() => { document.title = SCREEN_TITLE[screen] ? `${SCREEN_TITLE[screen]} | ミツカル` : 'ミツカル' }, [screen])
  // スマホの「戻る」操作（端のスワイプ／戻るボタン）で、アプリの前の画面に戻れるようにする
  const meRef = useRef(me); meRef.current = me
  useEffect(() => {
    history.replaceState({ s: 'welcome' }, '')
    const onPop = (e: PopStateEvent) => {
      const t = (e.state as { s?: Screen } | null)?.s
      if (!t) return
      setTerm(null); setModal(null)
      const diagnosed = !!meRef.current?.state.diagnosed
      setScreen(t === 'welcome' && diagnosed ? 'home' : t !== 'welcome' && t !== 'quiz' && !diagnosed ? 'welcome' : t)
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
  const needRows = screen === 'list' || screen === 'result' || screen === 'home' || (screen === 'detail' && list === null)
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
    if (ans.some((a) => a === null) || isRevealActive()) return
    setSubmitting(true)
    const rv = beginReveal() // 保存を待たずに、すぐ青い流体で画面を覆い始める
    try {
      await flush()
      const work = (async () => {
        const m = await api.saveDiagnosis({ answers: ans as number[] })
        let r: IndustryList | null = null
        try { r = await api.getIndustries() } catch { r = null }
        return { m, r }
      })()
      work.catch(() => undefined) // 8秒を超えて後から失敗しても未処理にならないように
      // 保存＋一覧取得が8秒を超えたら、青い幕で固まらないよう演出を外す（結果は届き次第そのまま表示）
      const res = await Promise.race([work, new Promise<'timeout'>((ok) => setTimeout(() => ok('timeout'), 8000))])
      if (res === 'timeout') {
        rv.cancel()
        const { m, r } = await work
        setMe(m); setLocalAxes(null); setList(r)
        go('result')
        return
      }
      const { m, r } = res
      // 青い流体が画面を完全に覆ってから、裏で結果画面に切り替える（結果が先にチラ見えしない）
      await rv.covered
      setMe(m); setLocalAxes(null); setList(r)
      go('result')
      const top = r && !r.noMatch ? r.items[0] : undefined
      rv.show({ typeName: personType(m.axes).name, topName: top?.name ?? null, score: top?.score ?? null })
    } catch (e) {
      rv.cancel()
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

  const onSizePref = (v: SizePref | null) => { patchLocal({ sizePref: v }); void save({ sizePref: v }) }
  const openIndustry = (id: string) => { setPendingAsk(null); setSelectedId(id); go('detail') }
  const askIndustry = (id: string, q: string) => { setPendingAsk({ id, q }); setSelectedId(id); go('detail') }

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
  const prevIndustry = rows && curIdx > 0 ? rows[curIdx - 1] : undefined
  const nextIndustry = rows && curIdx >= 0 ? rows[curIdx + 1] : undefined

  const detailNotes = useMemo(() => {
    if (!meta || !me || !axes) return null
    const manual = axes.stability !== me.computedAxes.stability || axes.growth !== me.computedAxes.growth
    return youNotes(axes, topAnswers(meta, me.state.answers), manual)
  }, [meta, me, axes])

  const nextAction = useMemo(() => {
    if (me?.state.skipped) return { text: '診断して、自分に近い業界を調べよう', target: 'quiz' as const }
    return { text: '相性の高い業界から見てみよう', target: 'list' as const }
  }, [me])

  // ---- 画面下部の固定アクション（親指が届く位置に、その画面で一番使う操作を置く） ----
  let bottomAction: ReactNode = null
  if (screen === 'quiz' && meta && quizIndex >= meta.questions.length) {
    bottomAction = <Btn className="flex-1 lg:hidden text-lg min-h-14" disabled={submitting} onClick={() => void finishQuiz()}>{submitting ? '保存しています…' : '結果を見る'}<ArrowRight size={20} /></Btn>
  }
  if (screen === 'result') {
    bottomAction = <Btn className="flex-1 lg:flex-none lg:px-10" onClick={() => go('list')}>業界一覧を見る<ArrowRight size={18} /></Btn>
  }
  // 画面（業界の前後移動も含む）が変わるたびに、メイン領域だけが160msで入る。最初の画面と、オープニング／診断完了演出の最中は入れない
  const mainKey = `${screen}-${selectedId}-${debugTick}`
  const anim = useRef({ key: '', on: false })
  if (boot === 'ready' && anim.current.key !== mainKey) anim.current = { key: mainKey, on: anim.current.key !== '' && !isOpeningActive() && !isRevealActive() }

  /** 左上のロゴ：診断済み（スキップ含む）ならホーム、そうでなければはじめの画面へ */
  const goHome = () => {
    if (!me?.state.diagnosed && !me?.state.skipped) return go('welcome')
    if (screen === 'home') window.scrollTo({ top: 0, behavior: 'smooth' })
    else go('home')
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
          {showNav && <Sidebar items={navItems} onNav={go} onHome={goHome} />}

          <div className="flex-1 min-w-0 min-h-dvh flex flex-col">
            {showHeader && <AppHeader title={SCREEN_TITLE[screen]} onBack={screen === 'detail' ? () => go('list') : undefined} />}
            {netError && (
              <div className="sticky top-14 z-20 bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center gap-2 text-sm text-amber-900" role="alert">
                <WifiOff size={16} className="shrink-0" /><span className="flex-1">{netError}</span>
                <button type="button" onClick={() => { setNetError(null); void loadAll() }} className="min-h-11 px-2 font-bold inline-flex items-center gap-1"><RefreshCw size={16} />再試行</button>
              </div>
            )}

            <main id="main" ref={mainRef} tabIndex={-1} key={mainKey} className={`${anim.current.on ? 'anim-screen' : ''} flex-1 flex flex-col`}>
              {screen === 'welcome' && <WelcomeScreen onStart={startQuiz} onSkip={() => (me?.state.diagnosed ? go('list') : void skipDiagnosis())} />}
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
                <ResultScreen meta={meta} me={me} axes={axes} rows={list} onOpen={openIndustry} onConsult={(id) => askIndustry(id, CONSULT_QUESTION)}
                  onFit={() => { setLocalAxes(null); patchLocal({ feedback: 'fit', adjusted: null }); void save({ adjusted: null, feedback: 'fit' }) }}
                  onAdjust={() => { setLocalAxes(me.axes); patchLocal({ feedback: 'adjust' }); void save({ adjusted: me.axes, feedback: 'adjust' }) }}
                  onSlide={(a) => { setLocalAxes(a); schedule('adjusted', { adjusted: a }) }}
                  onReset={() => { setLocalAxes(me.computedAxes); schedule('adjusted', { adjusted: me.computedAxes }) }} />
              )}
              {screen === 'home' && me && (
                <HomeScreen me={me} meta={meta} list={list} onOpen={openIndustry} onAsk={askIndustry} nextAction={{ text: nextAction.text, onClick: () => (nextAction.target === 'quiz' ? startQuiz() : go('list')) }}
                  onFeature={onFeature} onSeeResult={() => go('result')} setItems={(home) => { patchLocal({ home }); schedule('home', { home }) }} />
              )}
              {screen === 'list' && me && <ListScreen list={list} axes={me.axes} skipped={skipped} failed={listFailed} sizePref={me.state.sizePref ?? null} onSizePref={onSizePref} onOpen={openIndustry} onDiagnose={startQuiz} onRetry={() => setListTry((n) => n + 1)} />}
              {screen === 'detail' && selectedId && (
                <DetailScreen industryId={selectedId} reloadKey={profileKey} skipped={skipped} you={axes} notes={detailNotes} points={rows ?? []} sizePref={me?.state.sizePref ?? null} onSizePref={onSizePref} onError={onError} onDiagnose={startQuiz} prev={prevIndustry} next={nextIndustry} onOpen={openIndustry}
                  autoQuestion={pendingAsk?.id === selectedId ? pendingAsk?.q : null} onAutoSent={() => setPendingAsk(null)} />
              )}
              {screen === 'settings' && me && <SettingsScreen me={me} onDelete={() => setModal('delete')} onRetake={startQuiz} />}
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
                      {toast}
                    </div>
                  )}
                </div>
              )}
              {bottomAction && (
                <div className={`px-4 pt-2.5 lg:px-6 bg-white/95 backdrop-blur border-t border-navy-100 ${screen === 'quiz' ? 'lg:hidden' : ''} ${showNav ? 'pb-2.5' : 'pb-[calc(10px+env(safe-area-inset-bottom))]'}`}>
                  <div className="flex gap-2 lg:justify-end">{bottomAction}</div>
                </div>
              )}
              <p onClick={tapFooter} className="bg-navy-50 text-xs text-navy-500 text-center py-1 border-t border-navy-100">{SOURCE_FOOTER}{dataModeNote(list?.dataMode ?? meta.dataMode)}</p>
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

        {debugOn && <DebugPanel onClose={() => { setDebug(false); setDebugOn(false) }} onScreenReplay={() => setDebugTick((n) => n + 1)} onToast={() => setToast('テスト表示です')} />}

        <Sheet open={modal === 'delete'} onClose={() => setModal(null)} title="データをすべて削除しますか？"
          footer={
            <div className="grid gap-2">
              <Btn variant="danger" onClick={() => void deleteAll()}>削除する</Btn>
              <Btn variant="secondary" onClick={() => setModal(null)}>キャンセル</Btn>
            </div>
          }>
          <p className="text-sm leading-relaxed text-navy-700">診断の回答とホームの並べ方がサーバーからすべて消え、はじめの画面に戻ります。元には戻せません。</p>
        </Sheet>
      </div>
    </TermContext.Provider>
  )
}
