/**
 * 見せ方の部品：業界ごとのテーマカラー／診断のタイプ名／効いた質問／「あなたの答え→この業界」の文章。
 * 数字の計算（相性・スコア）はサーバー側のまま。ここは表示用の言い換えだけを行う。
 */
import type { ReactNode } from 'react'
import { Blocks, Briefcase, Clapperboard, Cloud, Gamepad2, Network, Building2 } from 'lucide-react'
import type { Axes, IndustryMetric, Meta, TrendPoint } from './api'
import { fmtMetric } from './charts'

// ---- 業界ごとのテーマカラー・アイコン -----------------------------------------
export interface Theme { color: string; icon: ReactNode }

const THEMES: Record<string, { color: string; Icon: typeof Building2 }> = {
  it_consulting: { color: '#6366f1', Icon: Briefcase },
  it_web_saas: { color: '#0ea5e9', Icon: Cloud },
  it_infra: { color: '#0d9488', Icon: Network },
  it_sier: { color: '#d97706', Icon: Blocks },
  entertainment: { color: '#db2777', Icon: Clapperboard },
  game: { color: '#7c3aed', Icon: Gamepad2 },
}

export function industryTheme(id: string, size = 20): Theme {
  const t = THEMES[id] ?? { color: '#2563eb', Icon: Building2 }
  return { color: t.color, icon: <t.Icon size={size} strokeWidth={1.9} /> }
}

/** 一覧の「すべて」の並び順（サーバーの順位とは別に、いつも同じ順で見られる） */
export const INDUSTRY_ORDER = ['it_consulting', 'it_web_saas', 'it_infra', 'it_sier', 'entertainment', 'game']

// ---- 診断のタイプ名 -------------------------------------------------------------
export function personType(a: Axes): { name: string; comment: string } {
  const s = a.stability, g = a.growth
  if (s >= 4 && g >= 4) return { name: '安定も成長も欲しい・両立型', comment: '長く安心して働きたい気持ちと、伸びる環境で挑戦したい気持ちの両方が強いタイプ。両方そろう業界は少ないので、どちらを優先するかが選ぶカギです。' }
  if (s >= 4) return { name: '堅実・じっくり型', comment: '先の見通しが立つ環境で、腰を据えて長く働きたいタイプ。財務に余裕のある業界や会社が合いやすいです。' }
  if (g >= 4) return { name: '成長・挑戦型', comment: '早いうちから責任ある仕事に挑み、伸びる分野で学び続けたいタイプ。変化の速い業界が合いやすい一方、会社ごとの差には注意です。' }
  if (s <= 2 && g <= 2) return { name: 'マイペース・自分軸型', comment: '安定や成長の数字より、自分のペースや好きな仕事を大事にしたいタイプ。業界の数字より、会社の雰囲気や仕事内容で選ぶのが向いています。' }
  return { name: 'バランス重視型', comment: '安定にも成長にも偏らず、ほどよく両方を見たいタイプ。業界ごとの差を見比べて、気になる点から絞っていきましょう。' }
}

// ---- 効いた質問 -----------------------------------------------------------------
const SHORT: [string, string][] = [
  ['長く働き', '長く働きたい'], ['責任のある', '早く任されたい'], ['先の見通し', '先の見通し'], ['伸びていく', '伸びる分野で働きたい'],
  ['つぶれにくい', 'つぶれにくさ'], ['新しい技術', '学び続けたい'], ['先行きが多少', '不安定でも面白さ'], ['変化の少ない', '変化の少ない仕事が好き'],
]
export interface Effect { label: string; value: number; axis: 'stability' | 'growth'; high: boolean }

/** 回答のうち、結果（その軸の高さ・低さ）に強く効いた上位3つ。逆向きの質問は反転して数える */
export function topAnswers(meta: Meta, answers: (number | null)[]): Effect[] {
  return meta.questions
    .map((q, i) => {
      const v = answers[i]
      if (v == null) return null
      const eff = q.reverse ? 6 - v : v
      const label = SHORT.find(([k]) => q.text.includes(k))?.[1] ?? q.text.slice(0, 12)
      return { label, value: v, axis: q.axis, high: eff >= 3, strength: Math.abs(eff - 3), i }
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && x.strength >= 1)
    .sort((a, b) => b.strength - a.strength || a.i - b.i)
    .slice(0, 3)
    .map(({ label, value, axis, high }) => ({ label, value, axis, high }))
}

// ---- 「あなたの答え→この業界」 --------------------------------------------------
interface IndustryLike {
  name: string; stability: number; growth: number
  metrics: IndustryMetric[]; trend: Record<string, TrendPoint[]>
}
export interface Insight {
  lead: string
  facts: string[]
  /** 合う点／ズレる点 */
  points: { label: string; ok: boolean; text: string }[]
}

function change(d: IndustryLike, key: string, label: string, unit: IndustryMetric['unit']): string | null {
  const t = (d.trend[key] ?? []).filter((p) => p.median != null && p.fy <= 2025)
  if (t.length < 2) return null
  const a = t[0], b = t[t.length - 1]
  return `${label}（中央値）：${a.fy}年度 ${fmtMetric(unit, a.median)} → ${b.fy}年度 ${fmtMetric(unit, b.median)}${b.n != null ? `（${b.n}社）` : ''}`
}

const closeness = (diff: number) => (Math.abs(diff) <= 0.7 ? 'close' : diff > 0 ? 'high' : 'low')
const preference = (v: number) => (v >= 4 ? '重視する' : v <= 2 ? 'あまり重視しない' : 'ほどほどに求める')

export function buildInsight(d: IndustryLike, you: Axes): Insight {
  const items = [
    { key: 'stability' as const, label: '安定性', ind: d.stability },
    { key: 'growth' as const, label: '成長性', ind: d.growth },
  ].map((x) => ({ ...x, you: you[x.key], diff: x.ind - you[x.key] }))

  const points = items.map((x) => {
    const c = closeness(x.diff)
    return {
      label: x.label, ok: c === 'close',
      text: c === 'close' ? `${x.label}が近い（希望${x.you}／業界${x.ind.toFixed(1)}）`
        : `${x.label}は業界のほうが${c === 'high' ? '高め' : '低め'}（希望${x.you}／業界${x.ind.toFixed(1)}）`,
    }
  })

  // 希望が強いほう（3から遠いほう）の軸で語る
  const main = [...items].sort((a, b) => Math.abs(b.you - 3) - Math.abs(a.you - 3))[0]
  const c = closeness(main.diff)
  const verdict = c === 'close' ? 'ほぼ希望どおり' : c === 'high' ? '希望より高め' : '希望より控えめ'
  const lead = `${main.label}を${preference(main.you)}あなた（希望${main.you}）に対して、${d.name}は${main.label}${main.ind.toFixed(1)}で、${verdict}です。`

  const eq = d.metrics.find((m) => m.key === 'equity_ratio' && m.median != null)
  const eqFact = eq ? `自己資本比率（中央値）：${fmtMetric('pct', eq.median)}${eq.n != null ? `（${eq.n}社）` : ''}` : null
  const facts = (main.key === 'growth'
    ? [change(d, 'revenue', '売上', 'yen'), change(d, 'profit_margin', '経常利益率', 'pct'), change(d, 'employee_count', '従業員数', 'people')]
    : [eqFact, change(d, 'profit_margin', '経常利益率', 'pct'), change(d, 'revenue', '売上', 'yen')]
  ).filter((x): x is string => !!x).slice(0, 3)

  return { lead, facts, points }
}

// ---- 5点満点のミニゲージ ---------------------------------------------------------
export function ScoreGauge({ label, value, color }: { label: string; value: number; color: string }) {
  const pct = Math.max(0, Math.min(100, (value / 5) * 100))
  return (
    <div className="min-w-0">
      <p className="flex items-baseline justify-between text-xs font-bold text-navy-600">
        <span>{label}</span>
        <span className="tabular-nums text-navy-900 text-sm">{value.toFixed(1)}<span className="text-navy-400 font-normal text-xs"> / 5</span></span>
      </p>
      <div className="mt-1 h-2 rounded-full bg-navy-100 overflow-hidden" role="img" aria-label={`${label} 5点満点中${value.toFixed(1)}`}>
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
      </div>
    </div>
  )
}

/** 希望との近さの記号（◎近い／○やや近い／△離れている） */
export function fitMark(diff: number): string {
  const a = Math.abs(diff)
  return a <= 0.5 ? '◎' : a <= 1.0 ? '○' : '△'
}

/** 一覧カード用：希望とのいちばん大きなズレを1行で（0.5以内なら「合う」） */
export function gapNote(r: { stability: number; growth: number }, you: Axes): { ok: boolean; text: string } {
  const rows = [
    { label: '安定性', ind: r.stability, you: you.stability },
    { label: '成長性', ind: r.growth, you: you.growth },
  ].map((x) => ({ ...x, diff: x.ind - x.you }))
  const far = [...rows].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0]
  if (Math.abs(far.diff) <= 0.5) return { ok: true, text: '安定性・成長性のどちらも、あなたの希望に近い' }
  return { ok: false, text: `${far.label}が${Math.abs(far.diff).toFixed(1)}${far.diff > 0 ? '高い' : '低い'}（希望${far.you}／業界${far.ind.toFixed(1)}）` }
}
