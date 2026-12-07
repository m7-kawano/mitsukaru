/**
 * サーバー（backend/：Python・FastAPI）との通信。型は backend/app/schemas.py と対応。
 *
 * 業界データ  … サーバーの app/catalog.py が提供（data/industries.json。★先輩のEDINET集計DBに差し替える）
 * 保存        … サーバーの SQLite に匿名IDで保存（Cookie は HttpOnly のため画面からは読めない）
 */

export type AxisKey = 'stability' | 'challenge' | 'expertise' | 'teamwork' | 'results' | 'freedom'
export type Axes = Record<AxisKey, number>
export type FeatureId = 'match' | 'retake'

export interface HomeItem { id: FeatureId; visible: boolean }
export interface UserState {
  answers: (number | null)[]
  adjusted: Axes | null
  feedback: 'fit' | 'adjust' | null
  diagnosed: boolean
  skipped: boolean
  home: HomeItem[]
}
export interface Me {
  exists: true
  state: UserState
  axes: Axes
  computedAxes: Axes
  skipped: boolean
  clarity: { level: 'low' | 'clear'; message: string }
  storage: { retentionDays: number; expiresOn: string }
}
export interface Meta {
  axes: { key: AxisKey; label: string }[]
  questions: string[]
  scale: string[]
  source: string
  referenceNote: string
  retentionDays: number
}
/** 一覧の1行。診断をスキップした場合、score と reason は null */
export interface IndustryListItem {
  id: string; name: string; companyCount: number; tags: string[]; feature: string
  score: number | null; reason: string | null
}
export interface IndustryMatch {
  score: number
  reason: string
  bestAxis: AxisKey
  axes: { axis: AxisKey; label: string; you: number; industry: number }[]
  strengths: AxisKey[]
  gaps: AxisKey[]
}
/** null の数字は、集計データが届くまで画面に「準備中」と表示される */
export interface IndustryNumbers {
  avgSalary: number | null; opMargin: number | null; revenueCagr: number | null; employeeGrowth: number | null; equityRatio: number | null
}
export interface IndustryDetail {
  id: string; name: string; companyCount: number; tags: string[]
  feature: string; fit: string; caution: string
  highlights: string[]; numbers: IndustryNumbers
  match: IndustryMatch | null
  source: string; referenceNote: string
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: Record<string, unknown>
  constructor(status: number, code: string, message: string, detail: Record<string, unknown> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.detail = detail
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Mitsukaru-Client': 'web' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApiError(0, 'network', 'サーバーに接続できません。通信環境を確認して、もう一度お試しください。')
  }
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = (data?.detail && typeof data.detail === 'object' ? data.detail : {}) as Record<string, unknown>
    throw new ApiError(res.status, String(d.code ?? 'error'), String(d.message ?? 'エラーが発生しました。もう一度お試しください。'), d)
  }
  return data as T
}

/** 読み込み表示が一瞬で消えてチラつかないよう、最低限の表示時間をとる */
export async function withMinDelay<T>(p: Promise<T>, ms = 500): Promise<T> {
  const [r] = await Promise.all([p, new Promise((ok) => setTimeout(ok, ms))])
  return r
}

export const api = {
  meta: () => request<Meta>('GET', '/meta'),
  me: () => request<Me | { exists: false }>('GET', '/me'),
  saveDiagnosis: (body: { answers: number[] }) => request<Me>('PUT', '/me/diagnosis', body),
  /** 診断をスキップして業界一覧を見る */
  skipDiagnosis: () => request<Me>('PUT', '/me/skip'),
  updateMe: (patch: Partial<Pick<UserState, 'adjusted' | 'feedback' | 'home'>>) => request<Me>('PATCH', '/me', patch),
  deleteAll: () => request<void>('DELETE', '/me'),

  // ---- 業界データ（サーバー側：data/industries.json。先輩のEDINET集計DBに差し替える） ----
  getIndustries: () => request<{ items: IndustryListItem[] }>('GET', '/industries'),
  getIndustry: (id: string) => request<IndustryDetail>('GET', `/industries/${encodeURIComponent(id)}`),
}
