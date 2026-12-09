/**
 * 業界ページの「AIに聞いてみる」。
 * この業界のデータ（DB／控え）だけを根拠に答える。どのモードで答えたか（AI／データから自動作成）は、回答ごとに必ず表示する。
 */
import { useEffect, useRef, useState } from 'react'
import { Bot, Database, RotateCcw, Send, Sparkles, User } from 'lucide-react'
import { api, ApiError, type AskMode, type ChatTurn } from './api'
import { Card } from './ui'

interface Msg extends ChatTurn { mode?: AskMode; fellBack?: boolean; error?: boolean }

/** 回答の本文：「結論：」→「・」の根拠 → 「※」の注意、の形に整えて表示する（形式に従っていない回答は、そのまま段落で表示） */
function AnswerBody({ text }: { text: string }) {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('出典'))
  const head = lines.find((l) => l.startsWith('結論'))
  const bullets = lines.filter((l) => /^[・•\-－]/.test(l))
  const notes = lines.filter((l) => l.startsWith('※'))
  const rest = lines.filter((l) => l !== head && !bullets.includes(l) && !notes.includes(l))
  return (
    <div className="space-y-2">
      {head && <p className="font-bold text-[15px] leading-snug text-navy-900">{head.replace(/^結論[：:]\s*/, '')}</p>}
      {rest.map((l, i) => <p key={i}>{l}</p>)}
      {bullets.length > 0 && (
        <ul className="space-y-1">
          {bullets.map((b, i) => (
            <li key={i} className="flex gap-2"><span className="mt-2 size-1.5 rounded-full bg-blue-500 shrink-0" aria-hidden /><span className="min-w-0">{b.replace(/^[・•\-－]\s*/, '')}</span></li>
          ))}
        </ul>
      )}
      {notes.map((n, i) => <p key={i} className="text-xs text-navy-500">{n}</p>)}
    </div>
  )
}
const MAX_LEN = 200

export function AskAI({ industryId, industryName, companyCount, starters, autoQuestion, onAutoSent }: {
  industryId: string; industryName: string; companyCount: number | null; mode?: AskMode; starters: string[]
  /** ホームのチップから来たとき：この質問を自動で送る（ユーザーがチップを押した場合だけ） */
  autoQuestion?: string | null; onAutoSent?: () => void
}) {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement>(null)
  const first = useRef(true)
  const wrapRef = useRef<HTMLDivElement>(null)
  const autoDone = useRef(false)
  const autoTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(autoTimer.current), [])

  useEffect(() => {
    if (first.current) { first.current = false; return }
    endRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [msgs, busy])

  async function send(q: string) {
    q = q.trim().slice(0, MAX_LEN)
    if (!q || busy) return
    const history: ChatTurn[] = msgs.filter((m) => !m.error).map(({ role, content }) => ({ role, content })).slice(-6)
    setMsgs((m) => [...m, { role: 'user', content: q }]); setText(''); setBusy(true)
    try {
      const [r] = await Promise.all([api.askIndustry(industryId, q, history), new Promise((ok) => setTimeout(ok, 600))])
      setMsgs((m) => [...m, { role: 'assistant', content: r.answer, mode: r.mode, fellBack: r.fellBack }])
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : 'うまく答えられませんでした。もう一度お試しください。'
      setMsgs((m) => [...m, { role: 'assistant', content: msg, error: true }])
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!autoQuestion || autoDone.current) return
    autoDone.current = true
    onAutoSent?.()
    // 画面が出そろってから、質問ボックスまでスクロールして送信
    autoTimer.current = window.setTimeout(() => {
      wrapRef.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      void send(autoQuestion)
    }, 250)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoQuestion])

  const basis = `金融庁 EDINET 集計データ${companyCount != null ? `（${companyCount}社）` : ''}をもとに回答`
  return (
    <div ref={wrapRef} className="scroll-mt-16">
    <Card className="mt-4 p-4 !bg-[#f2f8ff] !border-[#d0e4fa]">
      <div className="flex items-start gap-2">
        <h3 className="flex-1 font-bold text-navy-900 flex items-center gap-1.5"><Sparkles size={18} className="text-blue-600" />気になることを聞く</h3>
        {msgs.length > 0 && (
          <button type="button" onClick={() => setMsgs([])} className="shrink-0 -my-1 min-h-11 px-2 text-xs font-bold text-navy-600 inline-flex items-center gap-1 hover:text-navy-900">
            <RotateCcw size={14} />やり直す
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-navy-600 leading-relaxed flex items-start gap-1.5">
        <Database size={14} className="shrink-0 mt-0.5 text-blue-600" />
        <span>{basis}。データにないことは「分からない」と答えます。</span>
      </p>

      {msgs.length === 0 && (
        <div className="mt-3 flex flex-col lg:flex-row lg:flex-wrap gap-2" role="group" aria-label="質問の例">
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
              <div className={`min-w-0 max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                m.role === 'user' ? 'bg-navy-800 text-white whitespace-pre-line' : m.error ? 'bg-red-50 text-red-800 border border-red-200' : 'bg-white border border-navy-100 text-navy-900'}`}>
                {m.role === 'assistant' && !m.error ? <AnswerBody text={m.content} /> : m.content}
                {m.role === 'assistant' && !m.error && (
                  <span className="mt-2.5 pt-2 border-t border-navy-100 flex items-center gap-1.5 text-xs text-navy-500">
                    <Database size={12} className="shrink-0" />{basis}
                    {m.mode === 'ai' && <span className="ml-auto shrink-0 rounded px-1.5 py-0.5 bg-blue-50 text-blue-700 font-bold">AI</span>}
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
    </div>
  )
}
