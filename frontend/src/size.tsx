/**
 * 会社の規模感（従業員数・売上）の表示。
 *   SizePrefChips … 希望する規模の選択（小規模／中規模／大規模／こだわらない）。順位は変えない
 *   SizeTag       … 一覧のカードに出す小さな規模表示（小規模／中規模／大規模）
 *   SizeCard      … 業界紹介の「会社の規模感」。従業員数の分布を、規模帯の上に重ねて見せる
 * 数字は業界ごとの中央値と四分位だけ。会社ごとの値は持たないので、割合は「4社に1社以下」のような幅で言う。
 */
import type { ReactNode } from 'react'
import type { SizeBand, SizeInfo, SizePref } from './api'
import { fmtMetric } from './charts'
import { Section } from './ui'

const PREF_OPTIONS: { key: SizePref; label: string }[] = [
  { key: 'small', label: '小規模' },
  { key: 'mid', label: '中規模' },
  { key: 'large', label: '大規模' },
  { key: 'any', label: 'こだわらない' },
]

export function SizePrefChips({ value, onChange }: { value: SizePref | null; onChange: (v: SizePref | null) => void }) {
  return (
    <div className="grid grid-cols-[1fr_1fr_1fr_1.5fr] gap-0.5 p-[3px] rounded-[10px] bg-[#EEF4FA] max-w-md" role="group" aria-label="希望する会社の規模">
      {PREF_OPTIONS.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(value === o.key ? null : o.key)}
          className={`min-h-10 px-1 rounded-lg text-sm whitespace-nowrap transition-colors ${value === o.key ? 'bg-white text-blue-600 font-semibold shadow-[0_1px_2px_rgba(16,33,56,0.08)]' : 'text-navy-500 hover:text-navy-900'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** 希望の規模帯の会社が、この業界にどれくらいいるか。希望なし・こだわらないなら null */
export function sizeFit(size: SizeInfo | null, pref: SizePref | null): { band: SizeBand; text: string; tone: 'good' | 'weak' | 'plain' } | null {
  if (!size || !pref || pref === 'any') return null
  const band = size.bands.find((b) => b.key === pref)
  if (!band) return null
  const text = band.level === 'some' ? `${band.label}（${band.range}）の割合はこの数字からははっきりしません` : `${band.label}（${band.range}）の会社は${band.share}`
  return { band, text, tone: band.level === 'many' ? 'good' : band.level === 'few' ? 'weak' : 'plain' }
}

const people = (v: number | null) => fmtMetric('people', v) ?? '—'
const yen = (v: number | null) => fmtMetric('yen', v) ?? '—'

/** 一覧カードの小さな規模表示（「中規模」など）。中央値などの数字は業界紹介のカードにだけ出す */
export function SizeTag({ size }: { size: SizeInfo | null }) {
  if (!size) return null
  return <span className="rounded-full bg-navy-50 border border-navy-100 px-2 py-0.5 text-navy-600">{size.bandLabel}</span>
}

/** 規模の希望を選んでいるときだけ、一覧カードに出す一行 */
export function SizeFitLine({ size, pref }: { size: SizeInfo | null; pref: SizePref | null }) {
  const fit = sizeFit(size, pref)
  if (!fit) return null
  return <p className={`mt-3 text-sm font-bold ${fit.tone === 'good' ? 'text-blue-700' : fit.tone === 'weak' ? 'text-[#5a6b82]' : 'text-navy-600'}`}>{fit.text}</p>
}

// ---- 従業員数の分布（対数目盛）。規模帯を背景にして、25〜75%の範囲と中央値を重ねる ----
const W = 320, PAD = 8, MIN = 50, MAX = 5000, TICKS = [100, 300, 1000, 3000]
const px = (v: number) => PAD + ((Math.log(Math.min(Math.max(v, MIN), MAX)) - Math.log(MIN)) / (Math.log(MAX) - Math.log(MIN))) * (W - PAD * 2)
const BAND_FILL = ['#F2F8FF', '#EAF4FF', '#DCEBFB']

function SizeChart({ size }: { size: SizeInfo }) {
  const { p25, median, p75 } = size.employees
  if (p25 === null || median === null || p75 === null) return null
  const desc = `従業員数は中央値${people(median)}、25〜75%の範囲は${people(p25)}から${people(p75)}`
  return (
    <svg viewBox={`0 0 ${W} 84`} className="w-full" role="img" aria-label={desc}>
      {size.bands.map((b, i) => {
        const x0 = b.from ? px(b.from) : PAD, x1 = b.to ? px(b.to) : W - PAD
        return (
          <g key={b.key}>
            <rect x={x0} y={14} width={x1 - x0} height={34} fill={BAND_FILL[i]} />
            <text x={(x0 + x1) / 2} y={66} textAnchor="middle" fontSize="11" fontWeight="700" fill="#102138">{b.label}</text>
            <text x={(x0 + x1) / 2} y={79} textAnchor="middle" fontSize="9.5" fill="#5b6b82">{b.range}</text>
          </g>
        )
      })}
      {TICKS.map((t) => <line key={t} x1={px(t)} x2={px(t)} y1={14} y2={48} stroke="#bdd0e6" strokeDasharray="2 3" />)}
      <rect x={px(p25)} y={22} width={Math.max(px(p75) - px(p25), 2)} height={18} rx={4} fill="#1464C9" opacity={0.85} />
      <line x1={px(median)} x2={px(median)} y1={18} y2={44} stroke="#102138" strokeWidth={3} strokeLinecap="round" />
      <text x={px(median)} y={10} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#102138">中央値 {people(median)}</text>
    </svg>
  )
}

/** 業界紹介の「会社の規模感」。長い注釈は、呼び出し側がアコーディオン（children）に入れて渡す */
export function SizeCard({ size, pref, onPref, children }: { size: SizeInfo | null; pref: SizePref | null; onPref: (v: SizePref | null) => void; children?: ReactNode }) {
  if (!size) return null
  const { employees: e, revenue: r } = size
  const fit = sizeFit(size, pref)
  return (
    <Section title="会社の規模感">
      <p className="mt-1 text-sm text-navy-700 leading-relaxed">
        この業界の会社は<b className="text-navy-900">{size.bandLabel}クラスが中心</b>です。会社ごとの幅は大きく、規模はさまざまです。
      </p>
      <div className="mt-3"><SizeChart size={size} /></div>
      <p className="mt-1 text-xs text-navy-500">従業員数。青い帯が25〜75%の範囲（{people(e.p25)}〜{people(e.p75)}）</p>
      {r && r.median !== null && (
        <p className="mt-2 text-sm text-navy-700">売上の中央値 <b className="text-navy-900 tabular-nums">{yen(r.median)}</b>
          <span className="text-xs text-navy-500">（25〜75%：{yen(r.p25)}〜{yen(r.p75)}）</span></p>
      )}
      <div className="mt-4">
        <p className="text-sm font-bold text-navy-900">希望する会社の規模は？</p>
        <div className="mt-2"><SizePrefChips value={pref} onChange={onPref} /></div>
        {fit && <p className={`mt-2 text-sm font-bold ${fit.tone === 'good' ? 'text-blue-700' : fit.tone === 'weak' ? 'text-[#5a6b82]' : 'text-navy-700'}`}>{fit.text}</p>}
        <p className="mt-1.5 text-xs text-navy-500">※ 相性順位には混ぜません。従業員数の目安：{size.bands.map((b) => `${b.label} ${b.range}`).join(" ／ ")}</p>
      </div>
      {children && <div className="mt-4">{children}</div>}
    </Section>
  )
}
