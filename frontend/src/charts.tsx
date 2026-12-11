/**
 * 業界データの図と数字の整形。
 *   ValueMap   … 安定性（横）×成長性（縦）の地図。業界と「あなた」の位置が見える＝距離が近いほど相性が高い
 *   TrendChart … industry_trend の推移。母数が揃った年度だけが入っていて、欠けた年度は線をつながない（0として描かない）
 */
import { useRef, useState } from 'react'
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Axes, IndustryMetric, TrendPoint } from './api'

// ---- 数字の整形（DBの金額は円・人・%） -------------------------------------
export function fmtMetric(unit: IndustryMetric['unit'], v: number | null): string | null {
  if (v === null || v === undefined) return null
  if (unit === 'yen') {
    const a = Math.abs(v)
    if (a >= 1e12) return `${(v / 1e12).toFixed(1)}兆円`
    if (a >= 1e8) return `${Math.round(v / 1e8).toLocaleString()}億円`
    return `${Math.round(v / 1e4).toLocaleString()}万円`
  }
  if (unit === 'people') return `${Math.round(v).toLocaleString()}人`
  if (unit === 'pct') return `${v.toFixed(1)}%`
  return String(v)
}

export const METRIC_LABEL: Record<string, { label: string; unit: IndustryMetric['unit'] }> = {
  revenue: { label: '売上', unit: 'yen' },
  employee_count: { label: '従業員数', unit: 'people' },
  equity_ratio: { label: '自己資本比率', unit: 'pct' },
  profit_margin: { label: '経常利益率', unit: 'pct' },
  rev_per_emp: { label: '1人あたり売上', unit: 'yen' },
  rev_yoy: { label: '売上の前年比', unit: 'pct' },
  emp_yoy: { label: '従業員数の前年比', unit: 'pct' },
}
/** 専門学生にも伝わる短い言い換え（比較表・業界の数字の指標名に添える） */
export const METRIC_SUB: Record<string, string> = {
  equity_ratio: 'つぶれにくさ', profit_margin: '稼ぐ力', cagr: '売上の伸び', emp_cagr: '人員の伸び', rd_ratio: '開発投資',
}
export const TREND_ORDER = Object.keys(METRIC_LABEL)

// ---- 価値観の地図 ---------------------------------------------------------
export interface MapPoint { id: string; name: string; stability: number; growth: number }

/**
 * 「あなた」と、強調したい業界（activeId＝相性1位／いま見ている業界。同率1位なら複数）だけ常にラベルを出す。
 * ほかの業界は薄い点にして、ホバー／フォーカス／タップした点だけラベルを出す（ラベル同士の重なり防止）。
 * onSelect を渡すと点を押して業界紹介へ進める。スマホでは、1回目のタップでラベル、2回目で移動する。
 */
export function ValueMap({ points, you, activeId, onSelect }: { points: MapPoint[]; you?: Axes | null; activeId?: string | string[] | null; onSelect?: (id: string) => void }) {
  const W = 320, H = 300, L = 40, R = 14, T = 14, B = 38
  const x = (v: number) => L + ((v - 1) / 4) * (W - L - R)
  const y = (v: number) => H - B - ((v - 1) / 4) * (H - T - B)
  const ticks = [1, 2, 3, 4, 5]
  const active = new Set(Array.isArray(activeId) ? activeId : activeId ? [activeId] : [])
  const [picked, setPicked] = useState<string | null>(null)
  const touch = useRef(false)
  const hover = (id: string) => { if (!touch.current) setPicked(id) } // タッチ操作では、ホバー扱いの疑似イベントを無視する
  const shortName = (n: string) => n.replace(/（.*$/, '')
  return (
    <div>
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
      aria-label={`安定性と成長性の地図。${points.map((p) => `${p.name}（安定${p.stability.toFixed(1)}・成長${p.growth.toFixed(1)}）`).join('、')}${you ? `。あなたは安定${you.stability}・成長${you.growth}` : ''}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} stroke="#dfe8f2" />
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#dfe8f2" />
          <text x={x(t)} y={H - B + 14} fontSize="10" textAnchor="middle" fill="#5a6b82">{t}</text>
          <text x={L - 8} y={y(t) + 3} fontSize="10" textAnchor="end" fill="#5a6b82">{t}</text>
        </g>
      ))}
      <text x={(L + W - R) / 2} y={H - 6} fontSize="11" fontWeight="700" textAnchor="middle" fill="#46566d">安定性 →</text>
      <text x={11} y={(T + H - B) / 2} fontSize="11" fontWeight="700" textAnchor="middle" fill="#46566d" transform={`rotate(-90 11 ${(T + H - B) / 2})`}>成長性 →</text>
      {you && points.filter((p) => active.has(p.id)).map((p) => (
        <line key={`l${p.id}`} x1={x(you.stability)} y1={y(you.growth)} x2={x(p.stability)} y2={y(p.growth)} stroke="#1464c9" strokeWidth={1.5} strokeDasharray="3 3" />
      ))}
      {points.map((p) => {
        const on = active.has(p.id)
        const label = on || picked === p.id
        const right = p.stability < 3.05
        const interactive = !!onSelect || !on
        const name = `${p.name}（安定${p.stability.toFixed(1)}・成長${p.growth.toFixed(1)}）`
        const choose = () => {
          // スマホの1回目のタップはラベル表示だけ。2回目（または PC のクリック）で業界紹介へ
          if (onSelect && !(touch.current && picked !== p.id)) onSelect(p.id)
          else setPicked((c) => (c === p.id ? null : p.id))
        }
        return (
          <g key={p.id} tabIndex={interactive ? 0 : undefined} role={onSelect ? 'link' : interactive ? 'button' : undefined}
            aria-label={interactive ? (onSelect ? `${name}の業界紹介を開く` : name) : undefined}
            className={interactive ? 'cursor-pointer outline-none focus-visible:[&>circle:last-of-type]:stroke-[#102138]' : undefined}
            onPointerDown={(e) => { touch.current = e.pointerType === 'touch' }}
            onMouseEnter={interactive ? () => hover(p.id) : undefined} onMouseLeave={interactive ? () => setPicked(null) : undefined}
            onFocus={interactive ? () => hover(p.id) : undefined} onBlur={interactive ? () => setPicked(null) : undefined}
            onClick={interactive ? choose : undefined}
            onKeyDown={onSelect ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.id) } } : undefined}>
            {interactive && <circle cx={x(p.stability)} cy={y(p.growth)} r="16" fill="transparent" />}
            {on && <circle cx={x(p.stability)} cy={y(p.growth)} r="15" fill="#bae6fd" opacity="0.7" />}
            <circle cx={x(p.stability)} cy={y(p.growth)} r={on ? 8 : 5} fill={on ? '#1464c9' : '#b7c4d6'} stroke="#fff" strokeWidth="1.5" />
            {label && (
              <text x={x(p.stability) + (right ? 12 : -12)} y={y(p.growth) + 3.5} fontSize={on ? 11 : 10} fontWeight={on ? 700 : 500}
                textAnchor={right ? 'start' : 'end'} fill={on ? '#0e4fa1' : '#46566d'} paintOrder="stroke" stroke="#fff" strokeWidth="3.5">{shortName(p.name)}</text>
            )}
          </g>
        )
      })}
      {you && (
        <g className="anim-fade">
          <circle cx={x(you.stability)} cy={y(you.growth)} r="12" fill="#fff" stroke="#102138" strokeWidth="2" />
          <circle cx={x(you.stability)} cy={y(you.growth)} r="5" fill="#102138" />
          <text x={x(you.stability)} y={y(you.growth) - 17} fontSize="11" fontWeight="700" textAnchor="middle" fill="#102138" paintOrder="stroke" stroke="#fff" strokeWidth="4">あなた</text>
        </g>
      )}
    </svg>
    </div>
  )
}

// ---- 推移 -----------------------------------------------------------------
function scaleFor(unit: IndustryMetric['unit']): { div: number; suffix: string } {
  if (unit === 'yen') return { div: 1e8, suffix: '億円' }
  if (unit === 'people') return { div: 1, suffix: '人' }
  if (unit === 'pct') return { div: 1, suffix: '%' }
  return { div: 1, suffix: '' }
}

export function TrendChart({ trend }: { trend: Record<string, TrendPoint[]> }) {
  const keys = TREND_ORDER.filter((k) => trend[k]?.length)
  const [sel, setSel] = useState(keys.includes('revenue') ? 'revenue' : keys[0])
  if (!keys.length) return <p className="mt-2 text-sm text-navy-500">推移のデータは準備中です。</p>
  const key = keys.includes(sel) ? sel : keys[0]
  const info = METRIC_LABEL[key]
  const { div, suffix } = scaleFor(info.unit)
  const pts = trend[key]
  const years = pts.map((p) => p.fy)
  // 年度を連続させ、データの無い年度は null（線が途切れる。0として描かない）
  const data = Array.from({ length: Math.max(...years) - Math.min(...years) + 1 }, (_, i) => {
    const fy = Math.min(...years) + i
    const p = pts.find((q) => q.fy === fy)
    return { fy, v: p?.median != null ? p.median / div : null, p25: p?.p25 ?? null, p75: p?.p75 ?? null, n: p?.n ?? null }
  })
  return (
    <div>
      <div className="mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="推移の指標">
        {keys.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={k === key} onClick={() => setSel(k)}
            className={`min-h-11 px-3.5 rounded-full text-xs font-bold border ${k === key ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-navy-300 text-navy-700 hover:bg-navy-50'}`}>
            {METRIC_LABEL[k].label}
          </button>
        ))}
      </div>
      <div className="h-52 mt-2 -ml-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#dfe8f2" vertical={false} />
            <XAxis dataKey="fy" tick={{ fontSize: 11, fill: '#5a6b82' }} tickFormatter={(v) => `${v}`} />
            <YAxis tick={{ fontSize: 11, fill: '#5a6b82' }} width={52} domain={['auto', 'auto']}
              tickFormatter={(v) => (div > 1 ? Math.round(v).toLocaleString() : `${Math.round(v * 10) / 10}`)} />
            <Tooltip formatter={(v) => [v == null ? '—' : `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 })}${suffix}`, '中央値']}
              labelFormatter={(l) => `${l}年度`} />
            <Area type="monotone" dataKey="v" stroke="none" fill="#2eb4f0" fillOpacity={0.14} connectNulls={false} isAnimationActive={false} />
            <Line type="monotone" dataKey="v" stroke="#1464c9" strokeWidth={2} connectNulls={false} dot={{ r: 3.5, fill: '#1464c9', strokeWidth: 0 }} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-navy-500">{info.label}の中央値（単位：{suffix || '—'}）。母数がそろった年度だけを表示し、データの無い年度は線をつなぎません。{key === 'rev_yoy' || key === 'emp_yoy' ? '前年比は3年分です。' : ''}</p>
    </div>
  )
}
