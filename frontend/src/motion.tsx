/** 演出の部品（診断後の発表・進行バー）。デバッグパネルの速度切替のため、待ち時間は ms() を通す */

/** 本番は常に1。デバッグパネルのスロー再生のときだけ大きくなる */
export const motion = { scale: 1 }
export const ms = (n: number) => n * motion.scale

export function QuizProgress({ ratio, now, total, valuetext, fast }: { ratio: number; now: number; total: number; valuetext: string; fast?: boolean }) {
  return (
    <div className="flex-1 h-2 bg-navy-100 rounded-full overflow-hidden" role="progressbar" aria-label="診断の進み具合" aria-valuetext={valuetext} aria-valuemin={0} aria-valuemax={total} aria-valuenow={now}>
      <div className={`h-full bg-gradient-to-r from-blue-600 to-sky-500 rounded-full transition-all ${fast ? 'duration-100' : 'duration-300'}`} style={{ width: `${ratio * 100}%` }} />
    </div>
  )
}
