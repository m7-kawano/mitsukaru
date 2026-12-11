/**
 * 共通のUI部品
 *
 * ボタン配置の方針（ユーザビリティ）
 *  - スマホ：よく使う操作は画面下部＝親指が届く範囲に置く。上部には使う頻度の低い操作だけ。
 *  - タップ領域は高さ44px以上。専門用語の「?」も見た目より広い範囲で反応させる。
 *  - PC（幅1024px以上）：左にメニュー、本文は2列。キーボードでも操作できる。
 */
import { createContext, useContext, useEffect, useRef, type KeyboardEvent as _KE, type ReactNode, type CSSProperties } from 'react'
import { Check, ChevronDown, ChevronLeft, CircleHelp, RefreshCw, WifiOff, X } from 'lucide-react'
import { MitsukaruLogo } from './logo'

export const GLOSSARY = {
  相性スコア: 'あなたの「安定志向」「成長志向」（1〜5）と、業界の安定性・成長性スコアの近さを表す目安です。年収は使っていません。',
  安定性スコア: '業界の会社の自己資本比率（直近3年平均）をもとにした指標。1〜5で、高いほど財務が安定している傾向です。',
  成長性スコア: '業界の会社の売上の年平均成長率をもとにした指標。1〜5で、高いほど売上が伸びている傾向です。',
  中央値: '業界の会社を数字の小さい順に並べたときの真ん中の値。極端に大きい会社に引っ張られにくい目安です。',
  四分位: '真ん中の半分の会社が入る範囲（小さいほうから25%〜75%）。幅が広いほど、会社ごとの差が大きい業界です。',
  経常利益率: '売上のうち、本業と財務活動を合わせた利益（経常利益）として残った割合。会社によって有報が出している利益の種類が違うため、経常利益を基準にしています。',
  自己資本比率: '会社のお金のうち、返さなくてよいお金の割合。高いほど借金に頼らず、不況に強いといえます。',
  EDINET: '上場企業などが国に提出する有価証券報告書を、誰でも見られるように公開している国のシステムです。',
} as const
export type TermKey = keyof typeof GLOSSARY

export const TermContext = createContext<(k: TermKey) => void>(() => {})

/** 専門用語：タップで一言説明を表示（見た目は小さく、反応する範囲は縦44pxに広げている） */
export function Term({ k, children }: { k: TermKey; children?: ReactNode }) {
  const open = useContext(TermContext)
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); open(k) }} aria-haspopup="dialog" aria-label={`${typeof children === 'string' ? children : k}、用語の説明を見る`}
      className="inline-flex items-center gap-0.5 py-3 -my-3 underline decoration-dotted decoration-navy-500/60 underline-offset-4 text-left">
      {children ?? k}
      <CircleHelp size={14} strokeWidth={2} className="text-blue-600 shrink-0" />
    </button>
  )
}

export function Btn({ children, onClick, variant = 'primary', className = '', disabled, ariaPressed }: {
  children: ReactNode; onClick?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  className?: string; disabled?: boolean; ariaPressed?: boolean
}) {
  const styles = {
    primary: 'bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-700 disabled:bg-navy-300',
    secondary: 'bg-white text-navy-800 border border-navy-300 hover:bg-navy-50 active:bg-navy-100 disabled:opacity-50',
    ghost: 'text-blue-700 hover:bg-blue-50',
    danger: 'bg-white text-red-700 border border-red-200 hover:bg-red-50 active:bg-red-100',
  }[variant]
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-pressed={ariaPressed}
      className={`min-h-12 px-4 rounded-xl font-bold text-base inline-flex items-center justify-center gap-2 select-none transition active:scale-[0.98] disabled:active:scale-100 ${styles} ${className}`}>
      {children}
    </button>
  )
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`min-h-11 px-4 rounded-full text-sm font-bold border whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-navy-700 border-navy-300 hover:bg-navy-50'}`}>
      {active && <Check size={16} strokeWidth={2.5} />}
      {children}
    </button>
  )
}

/** 質問の例：押すとAIに聞く。白地・青の細枠・青字・末尾の矢印で「押せる」ことを示すピル型ボタン */
export function AskChip({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className="group min-h-11 px-3.5 py-2 rounded-full border border-[#C8DCF5] bg-white text-left text-sm font-medium text-blue-600 inline-flex items-center gap-1.5 transition-colors hover:bg-blue-50 hover:border-blue-600 active:bg-blue-100">
      <span className="min-w-0">{children}</span>
      <span aria-hidden className="shrink-0 text-xs transition-transform group-hover:translate-x-[3px]">→</span>
    </button>
  )
}

/** 小さな選択肢（条件の詳細設定などで使う） */
export function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div className="grid bg-navy-50 border border-navy-100 rounded-xl p-1 gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-lg text-sm font-bold px-1 ${value === o.value ? 'bg-white text-navy-900 shadow-sm' : 'text-navy-600 hover:text-navy-900'}`}>{o.label}</button>
      ))}
    </div>
  )
}

export function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button type="button" onClick={onRemove} aria-label={`「${label}」の絞り込みを外す`}
      className="min-h-11 pl-3.5 pr-2.5 rounded-full text-sm font-bold bg-navy-800 text-white inline-flex items-center gap-1">
      {label}<X size={16} />
    </button>
  )
}

export function Card({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div style={style} className={`bg-white border border-[#dfe8f2] rounded-2xl ${className}`}>{children}</div>
}

export function Tag({ children }: { children: ReactNode }) {
  return <span className="text-xs font-medium text-navy-600 inline-block">{children}</span>
}

export function Skeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="space-y-2.5" role="status" aria-label="読み込んでいます">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="shimmer h-4 bg-navy-100 rounded" aria-hidden style={{ width: `${95 - (i % 3) * 12}%` }} />
      ))}
    </div>
  )
}

/** 読み込みに失敗したときの表示（その場でやり直せる） */
export function ErrorState({ message = '読み込めませんでした。通信環境を確認して、もう一度お試しください。', onRetry }: { message?: string; onRetry: () => void }) {
  return (
    <div className="px-5 py-10 flex flex-col items-center text-center" role="alert">
      <span className="size-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center"><WifiOff size={22} /></span>
      <p className="mt-3 text-sm text-navy-700 max-w-xs">{message}</p>
      <Btn variant="secondary" className="mt-4 px-6" onClick={onRetry}><RefreshCw size={18} />もう一度読み込む</Btn>
    </div>
  )
}

/** 開閉できる補足（詳しい説明をたたんでおく）。開閉の矢印だけがアイコン */
export function Disclosure({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  return (
    <details className="group border-t border-[#E2EBF5]">
      <summary className="min-h-11 flex items-center justify-between gap-2 cursor-pointer select-none text-sm font-bold text-navy-600 list-none [&::-webkit-details-marker]:hidden">
        <span>{summary}</span>
        <ChevronDown size={16} className="shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-3 text-xs text-navy-600 leading-relaxed space-y-2">{children}</div>
    </details>
  )
}

/** ページ面に直接置く区切り：箱で囲まず、広めの縦余白と細い水平線で分ける */
export function Section({ title, children, className = '' }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`mt-9 pt-9 border-t border-[#E2EBF5] ${className}`}>
      {title && <h3 className="font-bold text-navy-900">{title}</h3>}
      {children}
    </section>
  )
}

export function Sheet({ open, onClose, title, children, footer }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    panel.current?.focus()
    // 背面がスクロールしないように固定。閉じたら元のボタンにフォーカスを戻す
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev; opener?.focus?.() }
  }, [open])
  // シートの中でTabキーを回し、背面にフォーカスが抜けないようにする
  const trapTab = (e: _KE<HTMLDivElement>) => {
    if (e.key !== 'Tab' || !panel.current) return
    const f = panel.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input, [tabindex]:not([tabindex="-1"])')
    if (f.length === 0) return
    const first = f[0], last = f[f.length - 1]
    if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }
  if (!open) return null
  return (
    <div className="anim-fade fixed inset-0 z-50 bg-navy-900/50 backdrop-blur-[2px] flex items-end lg:items-center justify-center" onClick={onClose}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} onKeyDown={trapTab}
        className="anim-sheet w-full max-w-[430px] sm:max-w-[480px] bg-white rounded-t-3xl lg:rounded-2xl max-h-[85dvh] flex flex-col outline-none shadow-xl">
        <div className="pt-2 flex justify-center lg:hidden" aria-hidden><span className="w-10 h-1 rounded-full bg-navy-200" /></div>
        <div className="flex items-center gap-2 pl-5 pr-2 pt-1 lg:pt-3">
          <h2 className="flex-1 text-lg font-bold text-navy-900">{title}</h2>
          <button type="button" onClick={onClose} className="size-11 inline-flex items-center justify-center rounded-full hover:bg-navy-50" aria-label="このシートを閉じる"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="border-t border-navy-100 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
  )
}

export function AppHeader({ title, onBack }: { title: string; onBack?: () => void }) {
  return (
    <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-navy-100 h-14 flex items-center px-2 lg:px-6 gap-1">
      {onBack && (
        <button type="button" onClick={onBack} className="size-11 inline-flex items-center justify-center rounded-full hover:bg-navy-50" aria-label="戻る">
          <ChevronLeft size={24} />
        </button>
      )}
      {!onBack && (
        <span className="lg:hidden pl-2"><MitsukaruLogo once="header" iconSize={20} /></span>
      )}
      <h1 className={`flex-1 min-w-0 font-bold text-navy-900 text-base lg:text-lg ${onBack ? '' : 'sr-only lg:not-sr-only'}`}>{title}</h1>
    </header>
  )
}

export type NavItem<K extends string> = { key: K; label: string; icon: ReactNode; active: boolean }

/** PC用：左のメニュー */
export function Sidebar<K extends string>({ items, onNav, onHome }: { items: NavItem<K>[]; onNav: (k: K) => void; onHome: () => void }) {
  return (
    <aside className="hidden lg:flex w-60 shrink-0 flex-col border-r border-navy-100 sticky top-0 h-dvh px-3 py-5 bg-white">
      <button type="button" onClick={onHome} aria-label="ホームへ戻る" className="px-3 self-start cursor-pointer transition-opacity hover:opacity-75">
        <MitsukaruLogo once="sidebar" iconSize={24} textClass="text-xl" className="!gap-2" />
      </button>
      <nav className="mt-6 flex flex-col gap-1" aria-label="メインメニュー">
        {items.map((n) => (
          <button key={n.key} type="button" onClick={() => onNav(n.key)} aria-current={n.active ? 'page' : undefined}
            className={`min-h-12 px-3 rounded-xl flex items-center gap-3 font-bold text-[15px] ${n.active ? 'bg-blue-50 text-blue-700' : 'text-navy-700 hover:bg-navy-50'}`}>
            {n.icon}{n.label}
          </button>
        ))}
      </nav>
    </aside>
  )
}

