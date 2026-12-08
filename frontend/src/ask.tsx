/**
 * 業界ページの「AIに聞いてみる」。
 * この業界のデータ（DB／控え）だけを根拠に答える。どのモードで答えたか（AI／データから自動作成）は、回答ごとに必ず表示する。
 */
import { useEffect, useRef, useState } from 'react'
import { Bot, RotateCcw, Send, Sparkles, User } from 'lucide-react'
import { api, ApiError, type AskMode, type ChatTurn } from './api'
import { Card } from './ui'

interface Msg extends ChatTurn { mode?: AskMode; fellBack?: boolean; error?: boolean }

const MODE_LABEL: Record<AskMode, string> = { ai: 'AIが回答', rule: 'データから自動で作成（AIなし）' }
const MAX_LEN = 200

export function AskAI({ industryId, industryName, mode, starters }: { industryId: string; industryName: string; mode: AskMode; starters: string[] }) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) { first.current = false; return }
    endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [msgs, busy])

  async function send(q: string) {
    q = q.trim().slice(0, MAX_LEN)
    if (!q || busy) return
    const history: ChatTurn[] = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content }))
    setMsgs((m) => [...m, { role: 'user', content: q }]); setText(''); setBusy(true)
    try {
      const [r] = await Promise.all([api.askIndustry(industryId, q, history), new Promise((ok) => setTimeout(ok, 600))])
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, mode: r.mode, fellBack: r.fellBack }])
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'うまく答えられませんでした。もう一度お試しください。'
      setMsgs((m) => [...m, { role: 'assistant', content: msg, error: true }])
    } finally { setBusy(false) }
  }

  const last = [...msgs].reverse().find((m) => m.mode)
  const shownMode = last?.mode ?? mode
  return (
    <Card className="mt-4 p-4 border-blue-200 bg-gradient-to-b from-blue-50/60 to-white">
      <div className="flex items-start gap-2">
        <h3 className="flex-1 font-bold text-navy-900 flex items-center gap-1.5"><Sparkles size={18} className="text-blue-600" />{industryName}について、AIに聞いてみる</h3>
        {msgs.length > 0 && (
          <button type="button" onClick={() => setMsgs([])} className="shrink-0 -my-1 min-h-11 px-2 text-xs font-bold text-navy-600 inline-flex items-center gap-1 hover:text-navy-900">
            <RotateCcw size={14} />やり直す
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-navy-600 leading-relaxed">
        この業界のデータ（金融庁 EDINET）だけをもとに答えます。社風や口コミなど、データにないことは「分からない」と答えます。
      </p>
      <p className="mt-1 text-xs font-bold text-navy-700" data-testid="ask-mode">
        <span className={`inline-block size-2 rounded-full mr-1.5 align-middle ${shownMode === 'ai' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        いまのモード：{MODE_LABEL[shownMode]}
      </p>

      {msgs.length === 0 && (
        <div className="mt-3 flex flex-col gap-2" role="group" aria-label="質問の例">
          {starters.map((s) => (
            <button key={s} type="button" onClick={() => void send(s)} disabled={busy}
              className="min-h-11 px-4 py-2 rounded-2xl border border-blue-200 bg-white text-left text-sm font-bold text-blue-800 hover:bg-blue-50 active:bg-blue-100 disabled:opacity-50">
              {s}
            </button>
          ))}
        </div>
      )}

      {(msgs.length > 0 || busy) && (
        <ul className="mt-3 space-y-3" aria-live="polite">
          {msgs.map((m, i) => (
            <li key={i} className={`flex gap-2 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
              <span className={`shrink-0 size-8 rounded-full flex items-center justify-center ${m.role === 'user' ? 'bg-navy-800 text-white' : 'bg-blue-100 text-blue-700'}`} aria-hidden>
                {m.role === 'user' ? <User size={16} /> : <Bot size={16} />}
              </span>
              <div className={`min-w-0 max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-line break-words ${
                m.role === 'user' ? 'bg-navy-800 text-white' : m.error ? 'bg-red-50 text-red-800 border border-red-200' : 'bg-white border border-navy-100 text-navy-900'}`}>
                {m.content}
                {m.role === 'assistant' && m.mode && (
                  <span className="mt-2 block text-xs font-bold text-navy-500">
                    {MODE_LABEL[m.mode]}{m.fellBack && '（AIにつながらなかったため）'}
                  </span>
                )}
              </div>
            </li>
          ))}
          {busy && (
            <li className="flex gap-2" aria-label="回答を作っています">
              <span className="shrink-0 size-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center" aria-hidden><Bot size={16} /></span>
              <div className="rounded-2xl px-3.5 py-3 bg-white border border-navy-100 flex items-center gap-1" aria-hidden>
                {[0, 1, 2].map((n) => <span key={n} className="size-2 rounded-full bg-navy-300 animate-pulse" style={{ animationDelay: `${n * 150}ms` }} />)}
              </div>
            </li>
          )}
          <div ref={endRef} />
        </ul>
      )}

      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(text) }}>
        <label className="sr-only" htmlFor="ask-input">{industryName}について質問する</label>
        <input id="ask-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_LEN} autoComplete="off" enterKeyHint="send"
          placeholder="質問を入力（例：伸びる？）"
          className="flex-1 min-w-0 min-h-12 px-4 rounded-xl border border-navy-300 bg-white text-base text-navy-900 placeholder:text-navy-400 focus:outline-none focus:ring-2 focus:ring-blue-500" />
        <button type="submit" disabled={busy || !text.trim()} aria-label="質問を送る"
          className="shrink-0 size-12 rounded-xl bg-blue-600 text-white inline-flex items-center justify-center hover:bg-blue-700 active:bg-blue-800 disabled:bg-navy-300">
          <Send size={20} />
        </button>
      </form>
    </Card>
  )
}
