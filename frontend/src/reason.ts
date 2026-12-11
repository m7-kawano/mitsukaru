/**
 * 「なぜこの業界がおすすめか」の1行と、業界詳細の「合う点／ズレる点」の根拠。
 * 材料は3つだけ：あなたの回答（または手動調整した値）／業界の安定性・成長性スコア／業界のEDINET中央値（自己資本比率・売上の年平均成長率）。
 * 売上の金額は使わない。数字の計算（相性・順位）はサーバー側のまま。ここは文章の組み立てだけを行う。
 */
import type { Axes, AxisKey, IndustryMetric } from './api'
import type { Effect } from './insight'

/** 診断済みの人が最初に押せる相談の質問（結果画面の青リンクからも自動で送る） */
export const CONSULT_QUESTION = '私にこの業界が合う理由と注意点は？'

const AXES: { key: AxisKey; label: string }[] = [{ key: 'stability', label: '安定性' }, { key: 'growth', label: '成長性' }]
/** 近いとみなす幅（業界詳細の「合う点」と同じ） */
export const CLOSE = 0.7

// 回答タグ（効いた質問）→ 「◯◯」の言い方
const PHRASE: Record<string, string> = {
  '長く働きたい': '長く働きたい', '先の見通し': '先の見通し重視', 'つぶれにくさ': 'つぶれにくさ重視',
  '早く任されたい': '早く任されたい', '伸びる分野で働きたい': '伸びる分野で働きたい', '学び続けたい': '学び続けたい',
}

/** quote／owner＝おすすめ理由の1行用。plain＝業界詳細の「安定性／成長性」行用の言い方 */
export interface YouNote { quote: string; owner: string; plain: string }
export type YouNotes = Record<AxisKey, YouNote>

const level = (label: string, v: number) => (v >= 4 ? `${label}重視（${v}）` : v <= 2 ? `${label}は重視しない（${v}）` : `${label}はほどほど（${v}）`)

/** 軸ごとの「あなたの希望」の言い方。手動調整中は調整後の値、それ以外は効いた回答の言葉（なければ重視度） */
export function youNotes(axes: Axes, effects: Effect[], manual: boolean): YouNotes {
  const out = {} as YouNotes
  for (const { key, label } of AXES) {
    const eff = !manual && axes[key] >= 4 ? effects.find((e) => e.axis === key && e.high && PHRASE[e.label]) : undefined
    const v = axes[key], short = label.slice(0, 2)
    const plain = manual ? `調整した希望（${short} ${v}）`
      : eff ? `「${PHRASE[eff.label]}」` : v >= 4 ? `「${label}重視」` : v <= 2 ? `${label}を重視しない希望` : `ほどほどの${short}志向`
    out[key] = manual
      ? { quote: `「${level(label, v)}」`, owner: '調整した', plain }
      : { quote: `「${eff ? PHRASE[eff.label] : level(label, v)}」`, owner: 'あなたの', plain }
  }
  return out
}

export interface Ev { name: string; value: string; clause: string; brief: string }
interface IndLike { stability: number; growth: number; metrics: IndustryMetric[] }

const median = (d: IndLike, key: string) => d.metrics.find((m) => m.key === key)?.median ?? null
const signed = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`

/** 軸ごとのEDINET実数1つ（安定性＝自己資本比率、成長性＝売上の年平均成長率）。取れないときは null */
export function evidence(d: IndLike, key: AxisKey): Ev | null {
  if (key === 'stability') {
    const v = median(d, 'equity_ratio')
    if (v === null) return null
    const value = `${v.toFixed(1)}%`
    return { name: '自己資本比率', value, brief: `自己資本比率 ${value}`, clause: `自己資本比率 ${value}と${d.stability >= 3.5 ? '財務の土台が厚い' : d.stability >= 2.5 ? '標準的な水準にある' : '控えめな水準にある'}` }
  }
  const v = median(d, 'cagr')
  if (v === null) return null
  const value = signed(v)
  return { name: '売上の年平均成長率', value, brief: `売上成長 ${value}`, clause: v >= 0 ? `売上は年平均 ${value}ペースで伸びている` : `売上は年平均 ${value}と縮んでいる` }
}

/** 業界詳細の「安定性／成長性」1行分。例：希望に近い — 「長く働きたい」に対し、自己資本比率 66.2%。実数が取れない軸は、スコア比較だけにする */
export function pointText(d: IndLike, key: AxisKey, you: Axes, notes: YouNotes): { key: AxisKey; label: string; ok: boolean; state: string; text: string } {
  const label = AXES.find((a) => a.key === key)!.label
  const ind = d[key], diff = ind - you[key]
  const ok = Math.abs(diff) <= CLOSE
  const state = ok ? '希望に近い' : 'やや差あり'
  const ev = evidence(d, key)
  const text = ev
    ? `${notes[key].plain}に対し、${key === 'stability' ? `${ev.name} ${ev.value}` : `売上は年平均 ${ev.value}`}`
    : `希望${you[key]}／業界${ind.toFixed(1)}`
  return { key, label, ok, state, text }
}

/** 診断結果の上位業界に添える、おすすめ理由の1行。近い軸があれば根拠つきで、ズレがあれば正直に書く */
export function reasonLine(d: IndLike, you: Axes, notes: YouNotes): string {
  const info = AXES.map(({ key, label }) => ({ key, label, ev: evidence(d, key), close: Math.abs(d[key] - you[key]) <= CLOSE }))
  const short = (i: typeof info[number]) => (i.ev ? i.ev.brief : `${i.label}スコア ${d[i.key].toFixed(1)}`)
  const [s, g] = info
  if (s.close && g.close) {
    if (you.stability === 3 && you.growth === 3) return `安定も成長も「ほどほど」の希望に対し、${short(s)}・${short(g)}と中間的で近い`
    const main = Math.abs(you.growth - 3) > Math.abs(you.stability - 3) ? g : s  // 希望が強いほうの軸で語る
    const n = notes[main.key]
    const manual = n.owner === '調整した'
    if (manual) return `${n.owner}${n.quote}に対し、${short(main)}で近い`  // 調整中は短く（行が間延びしないように）
    return `${n.quote}に対し、${main.ev ? main.ev.clause : `${main.label}スコア ${d[main.key].toFixed(1)}`}ため近い`
  }
  if (s.close || g.close) {
    const c = s.close ? s : g, f = s.close ? g : s
    return `${c.label}は近い（${short(c)}）が、${f.label}はやや差あり（${short(f)}）`
  }
  return `安定性・成長性ともに希望とやや差あり（${short(s)}・${short(g)}）`
}
