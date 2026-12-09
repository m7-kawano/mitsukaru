/** 演出の部品（診断後の発表・進行バー）。デバッグパネルの速度切替のため、待ち時間は ms() を通す */
import { useEffect, useState } from 'react'

/** 本番は常に1。デバッグパネルのスロー再生のときだけ大きくなる */
export const motion = { scale: 1 }
export const ms = (n: number) => n * motion.scale

export function QuizProgress({ ratio, now, total, valuetext }: { ratio: number; now: number; total: number; valuetext: string }) {
  return (
    <div className="flex-1 h-2 bg-navy-100 rounded-full overflow-hidden" role="progressbar" aria-label="診断の進み具合" aria-valuetext={valuetext} aria-valuemin={0} aria-valuemax={total} aria-valuenow={now}>
      <div className="h-full bg-gradient-to-r from-blue-600 to-sky-500 rounded-full transition-all duration-300" style={{ width: `${ratio * 100}%` }} />
    </div>
  )
}

/** 診断を終えた直後の発表：タイプ → いちばん近い業界。タップでスキップ */
export function RevealOverlay({ typeName, topName, score, onDone }: { typeName: string; topName: string; score: number | null; onDone: () => void }) {
  const [phase, setPhase] = useState(0)
  useEffect(() => {
    const t1 = setTimeout(() => setPhase(1), ms(900))
    const t2 = setTimeout(onDone, ms(2300))
    return () => { clearTimeout(t1); clearTimeout(t2) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button type="button" onClick={onDone} aria-label="結果を見る" className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#f5f8fc] px-6 text-center">
      {phase === 0 ? (
        <div key="p0" className="anim-fade">
          <p className="text-sm font-bold text-navy-500">あなたのタイプ</p>
          <p className="mt-3 text-3xl lg:text-5xl font-bold text-navy-900 leading-snug">{typeName}</p>
        </div>
      ) : (
        <div key="p1" className="anim-fade">
          <p className="text-sm font-bold text-navy-500">いちばん近い業界</p>
          <p className="mt-3 text-4xl lg:text-6xl font-bold text-navy-900">{topName}</p>
          {score !== null && <p className="mt-3 text-5xl lg:text-6xl font-bold tabular-nums text-blue-600">{score}<span className="text-2xl text-navy-500">%</span></p>}
        </div>
      )}
    </button>
  )
}
