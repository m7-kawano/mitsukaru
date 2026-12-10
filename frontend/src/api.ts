/**
 * サーバー（backend/：Python・FastAPI）との通信。型は backend/app/schemas.py と対応。
 *
 * 業界データ  … サーバーの app/catalog.py が提供（Neon PostgreSQL。つながらないときは保存済みの控え）
 * 保存        … サーバーの SQLite に匿名IDで保存（Cookie は HttpOnly のため画面からは読めない）
 */

export type AxisKey = 'stability' | 'growth'
/** あなたの希望（1〜5）。DBの安定性・成長性スコアと同じ尺度 */
export type Axes = Record<AxisKey, number>
export type FeatureId = 'match' | 'retake'
/** db＝DBから取得 / snapshot＝DBの保存済みの控え / provisional＝概算値（DBにも控えにもつながらないとき） */
/** 会社の規模の希望（any＝こだわらない）。順位には使わず、業界の中の会社の幅を見せるために使う */
export type SizePref = 'small' | 'mid' | 'large' | 'any'
export type DataMode = 'db' | 'snapshot' | 'provisional'

export interface HomeItem { id: FeatureId; visible: boolean }
export interface UserState {
  answers: (number | null)[]
  adjusted: Axes | null
  feedback: 'fit' | 'adjust' | null
  diagnosed: boolean
  skipped: boolean
  home: HomeItem[]
  sizePref: SizePref | null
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
  axes: { key: AxisKey; label: string; hint: string }[]
  /** 質問。axis＝どの軸の質問か／reverse＝逆向きの質問（当てはまるほど希望が低い） */
  questions: { text: string; axis: AxisKey; reverse: boolean }[]
  scale: string[]
  source: string
  referenceNote: string
  dataMode: DataMode
  retentionDays: number
}
/** 一覧の1行。診断をスキップした場合、score・reason・rank は null */
export interface IndustryListItem {
  id: string; name: string; companyCount: number | null; tags: string[]; feature: string
  stability: number; growth: number
  rank: number | null; tie: boolean
  size: SizeInfo | null
  score: number | null; reason: string | null
}
/** 規模帯ごとの会社の多さ。四分位から言える範囲だけ（level＝多い／一部／少ない、share＝言い回し） */
export interface SizeBand { key: 'small' | 'mid' | 'large'; label: string; range: string; from: number; to: number | null; level: 'many' | 'some' | 'few'; share: string }
export interface SizeSpread { p25: number | null; median: number | null; p75: number | null; n: number | null }
/** 業界の規模感（従業員数・売上の分布）。従業員数が取れない場合は null */
export interface SizeInfo { employees: SizeSpread; revenue: SizeSpread | null; band: SizeBand['key']; bandLabel: string; bands: SizeBand[] }
export interface IndustryList {
  items: IndustryListItem[]
  /** 1位でも相性が低い：「志向に近い業界が見つかりませんでした」を出す */
  noMatch: boolean
  /** 6業界の相性が近い値に固まっている（真ん中に答えた人） */
  lowContrast: boolean
  source: string; dataMode: DataMode
}
export interface MatchAxis { axis: AxisKey; label: string; you: number; industry: number; diff: number; n: number | null }
export interface IndustryMatch { score: number; distance: number; reason: string; axes: MatchAxis[] }
/** 指標の中央値と四分位。値が無ければ null（0として扱わない） */
export interface IndustryMetric {
  key: string; label: string; unit: 'yen' | 'people' | 'pct' | 'raw'
  median: number | null; p25: number | null; p75: number | null; n: number | null
}
export interface TrendPoint { fy: number; median: number | null; p25: number | null; p75: number | null; n: number | null }
export interface IndustryDetail {
  id: string; name: string; companyCount: number | null; tags: string[]
  definition: string | null; summary: string; fit: string; caution: string
  stability: number; growth: number; stabilityN: number | null; growthN: number | null
  metrics: IndustryMetric[]
  trend: Record<string, TrendPoint[]>
  match: IndustryMatch | null
  size: SizeInfo | null
  /** 「AIに聞く」：いま使えるモード（ai＝AIで回答／rule＝データから組み立てる）と、最初に出す質問例 */
  ask: { mode: AskMode; starters: string[] }
  source: string; referenceNote: string; dataMode: DataMode
}

export type AskMode = 'ai' | 'rule'
export interface ChatTurn { role: 'user' | 'assistant'; content: string }
export interface AskReply { answer: string; mode: AskMode; model: string | null; fellBack: boolean; source: string; dataMode: DataMode }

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

const TIMEOUT_MS = 25_000, ASK_TIMEOUT_MS = 30_000

async function request<T>(method: string, path: string, body?: unknown, timeoutMs = TIMEOUT_MS): Promise<T> {
  let res: Response
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs) // 応答が来ないとき（Renderの起動待ちなど）に画面が固まらないように
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Mitsukaru-Client': 'web' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    })
  } catch {
    clearTimeout(timer)
    throw new ApiError(0, 'network', 'サーバーに接続できません。通信環境を確認して、もう一度お試しください。')
  }
  clearTimeout(timer)
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = (data?.detail && typeof data.detail === 'object' ? data.detail : {}) as Record<string, unknown>
    throw new ApiError(res.status, String(d.code ?? 'error'), String(d.message ?? 'エラーが発生しました。もう一度お試しください。'), d)
  }
  return data as T
}

/** 回答の途中経過（サーバーから Server-Sent Events で届く） */
export type AskStreamEvent =
  | { type: 'status'; status: 'searching' | 'searched' }
  | { type: 'text'; text: string }
  | { type: 'citation'; citation: { url: string; title: string } }
  | { type: 'replace'; answer: string }
  | ({ type: 'done' } & Omit<AskReply, 'answer'> & { webSearched?: boolean })

/**
 * 回答を、できたところから順に受け取る（fetch + ReadableStream）。signal で中断できる。
 * 失敗したら ApiError を投げる（呼び出し側で通常の質問APIにやり直せる）。
 */
async function askStream(id: string, question: string, history: ChatTurn[], onEvent: (e: AskStreamEvent) => void, signal?: AbortSignal): Promise<void> {
  let res: Response
  try {
    res = await fetch(`/api/industries/${encodeURIComponent(id)}/ask/stream`, {
      method: 'POST', credentials: 'same-origin', signal,
      headers: { 'Content-Type': 'application/json', 'X-Mitsukaru-Client': 'web', Accept: 'text/event-stream' },
      body: JSON.stringify({ question, history }),
    })
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e
    throw new ApiError(0, 'network', 'サーバーに接続できません。通信環境を確認して、もう一度お試しください。')
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}))
    const d = (data?.detail && typeof data.detail === 'object' ? data.detail : {}) as Record<string, unknown>
    throw new ApiError(res.status, String(d.code ?? 'error'), String(d.message ?? 'エラーが発生しました。もう一度お試しください。'), d)
  }
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i: number
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const line = chunk.split('\n').find((l) => l.startsWith('data:'))
      if (!line) continue
      try { onEvent(JSON.parse(line.slice(5).trim()) as AskStreamEvent) } catch { /* 壊れた1件は読み飛ばす */ }
    }
  }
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
  updateMe: (patch: Partial<Pick<UserState, 'adjusted' | 'feedback' | 'home' | 'sizePref'>>) => request<Me>('PATCH', '/me', patch),
  deleteAll: () => request<void>('DELETE', '/me'),

  // ---- 業界データ（サーバー側：DB → 控え → 概算値の順） ----
  getIndustries: () => request<IndustryList>('GET', '/industries'),
  /** 業界のデータだけを根拠にAIが答える（AIが使えないときはルールベース。どちらかが reply.mode に入る） */
  askIndustry: (id: string, question: string, history: ChatTurn[]) =>
    request<AskReply>('POST', `/industries/${encodeURIComponent(id)}/ask`, { question, history }, ASK_TIMEOUT_MS),
  askIndustryStream: askStream,
  getIndustry: (id: string) => request<IndustryDetail>('GET', `/industries/${encodeURIComponent(id)}`),
}
