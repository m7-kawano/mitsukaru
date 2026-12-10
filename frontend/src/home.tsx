/**
 * ホーム用の部品：EDINET集計データのハイライト（一覧API・業界詳細APIの実データから算出。ダミーは使わない）。
 */
import type { IndustryDetail, IndustryListItem } from './api'
import { fmtMetric } from './charts'

export interface Highlight { key: string; label: string; industryId: string; industryName: string; value: string; note: string }

/** 6業界のうち、指標が最も高い業界を返す（同値は先頭）。値が無い業界は対象外 */
function top<T>(rows: T[], get: (r: T) => number | null | undefined): { row: T; v: number } | null {
  let best: { row: T; v: number } | null = null
  for (const r of rows) {
    const v = get(r)
    if (v == null) continue
    if (!best || v > best.v) best = { row: r, v }
  }
  return best
}

export function computeHighlights(items: IndustryListItem[], details: IndustryDetail[] | null): Highlight[] {
  const out: Highlight[] = []
  const s = top(items, (r) => r.stability)
  if (s) out.push({ key: 'stability', label: '安定性スコア No.1', industryId: s.row.id, industryName: s.row.name, value: s.v.toFixed(2), note: '/ 5' })
  const g = top(items, (r) => r.growth)
  if (g) out.push({ key: 'growth', label: '成長性スコア No.1', industryId: g.row.id, industryName: g.row.name, value: g.v.toFixed(2), note: '/ 5' })
  if (details) {
    const margin = (d: IndustryDetail) => d.metrics.find((m) => m.key === 'profit_margin')?.median ?? null
    const p = top(details, margin)
    const m = p && p.row.metrics.find((x) => x.key === 'profit_margin')
    if (p && m) out.push({ key: 'profit', label: '経常利益率（中央値）No.1', industryId: p.row.id, industryName: p.row.name, value: fmtMetric('pct', p.v) ?? '', note: m.n != null ? `${m.n}社` : '' })
  }
  return out
}
