/**
 * 将来イメージ（隠しモード）。URL に ?stage2=1 を付けたときだけ出る。普段の画面は変わらない。
 *   ?stage2=1      … 業界紹介の規模感カードの下に、企業掲載（広告）枠の将来イメージ
 *   ?stage2=school … 学校向け画面（クラスの診断結果の集計）の将来イメージ
 *   ?stage2=0      … 解除
 * 会社名・人数・集計はすべて架空のサンプル。実在の会社・学校とは関係ない。
 */
import type { SizeInfo, SizePref } from './api'
import { Card } from './ui'

const KEY = 'mk_stage2'

export function readStage2(): '' | '1' | 'school' {
  try {
    const q = new URLSearchParams(location.search).get('stage2')
    if (q === '1' || q === 'school') sessionStorage.setItem(KEY, q)
    else if (q === '0') sessionStorage.removeItem(KEY)
    const v = sessionStorage.getItem(KEY)
    return v === '1' || v === 'school' ? v : ''
  } catch { return '' }
}

const BAND_LABEL = { small: '小規模', mid: '中堅', large: '大手' } as const
const RANGE = { small: '〜299人', mid: '300〜999人', large: '1,000人〜' } as const
const SAMPLES: Record<'small' | 'mid' | 'large', { n: string; size: string; text: string }[]> = {
  small: [
    { n: 'A社', size: '約120人', text: '少人数で幅広く担当。入社1年目から顧客と直接やり取りする。' },
    { n: 'B社', size: '約200人', text: '特定の分野に絞った専門性が強み。若手の提案が通りやすい。' },
    { n: 'C社', size: '約80人', text: '立ち上げ期の事業が多く、役割がはっきり決まっていない。' },
  ],
  mid: [
    { n: 'A社', size: '約600人', text: '業務改革とシステム導入を一体で支援。若手から顧客対応を任せる方針。' },
    { n: 'B社', size: '約420人', text: '製造業向けに強み。新卒研修は半年、配属は面談で決定。' },
    { n: 'C社', size: '約850人', text: '金融・公共向けの戦略づくりを支援。OB・OG訪問の受付あり。' },
  ],
  large: [
    { n: 'A社', size: '約3,000人', text: '複数の事業部があり、配属で仕事が大きく変わる。研修が手厚い。' },
    { n: 'B社', size: '約1,800人', text: '大手顧客が中心。大規模案件の一部を担当しながら学べる。' },
    { n: 'C社', size: '約1,200人', text: '海外拠点が多く、数年目から海外案件に関わる機会がある。' },
  ],
}

export function Stage2Ads({ size, pref }: { size: SizeInfo | null; pref: SizePref | null }) {
  const key = pref === 'small' || pref === 'large' ? pref : 'mid'
  const band = BAND_LABEL[key]
  return (
    <section className="mt-4 rounded-2xl border-2 border-dashed border-blue-600 bg-[#F2F8FF] p-4" aria-label="企業掲載の将来イメージ">
      <p className="text-xs font-bold text-amber-900 bg-amber-100 rounded px-2 py-1 inline-block">将来イメージ（架空の会社）</p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <h3 className="font-bold text-navy-900">この業界・{band}規模の会社の例</h3>
        <span className="shrink-0 rounded bg-navy-900 px-2 py-0.5 text-[11px] font-bold text-white tracking-wide">広告</span>
      </div>
      <p className="mt-1 text-xs text-navy-600">{pref && pref !== 'any' ? `希望「${band}（${RANGE[key]}）」で絞り込み` : `規模の希望が未選択のため「${band}」を表示`}・掲載企業のみ</p>
      {SAMPLES[key].map((c, i) => (
        <div key={c.n} className="mt-2.5 flex gap-3 rounded-xl border border-[#dfe8f2] bg-white p-3">
          <div className="size-10 shrink-0 rounded-[10px] bg-navy-50 text-blue-700 font-extrabold flex items-center justify-center">{'ABC'[i]}</div>
          <div className="min-w-0">
            <p><b className="text-navy-900">{c.n}</b> <span className="ml-1 rounded-full bg-navy-50 px-2 py-0.5 text-xs text-blue-700">{c.size}</span></p>
            <p className="mt-0.5 text-xs text-navy-600 leading-relaxed">{c.text}</p>
            <span className="mt-2 inline-block rounded-full bg-blue-600 px-3.5 py-1.5 text-xs text-white">会社の紹介を見る</span>
          </div>
        </div>
      ))}
      <p className="mt-3 rounded-lg border border-[#dfe8f2] bg-white p-3 text-xs text-navy-900 leading-relaxed">
        <b>企業が掲載費を払っている広告枠です。相性%・業界の順位には影響しません。</b>掲載がない会社が劣る、という意味でもありません。
        {size && <span className="text-navy-500">（この業界の規模感は上の「会社の規模感」が出典：金融庁 EDINET）</span>}
      </p>
      <p className="mt-2 text-xs text-navy-500"><a className="underline text-blue-700" href="?stage2=school">第1段階：学校向け画面のイメージを見る</a>　<a className="underline text-blue-700" href="?stage2=0">将来イメージを閉じる</a></p>
    </section>
  )
}

const DIST: [string, number][] = [['自社Web・SaaS', 11], ['ITコンサル・DX', 8], ['SIer・受託開発', 6], ['ゲーム', 5], ['エンタメ', 3], ['通信・インフラ', 1]]

export function SchoolPreview() {
  return (
    <div className="min-h-dvh bg-[#F5F8FC] text-navy-900">
      <div className="bg-amber-100 text-amber-900 text-xs text-center py-1.5 px-3">将来イメージ（第1段階：学校が支払う）／ 数字はすべて架空のサンプルです</div>
      <div className="mx-auto max-w-5xl p-4 sm:p-8">
        <p className="text-xs text-navy-500">学校向け画面 ／ キャリアセンター</p>
        <h1 className="mt-1 text-2xl sm:text-3xl font-bold">3年Aクラス（40人）の診断結果</h1>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[['診断済み', '34 / 40人'], ['いちばん多い第1希望', '自社Web・SaaS'], ['「まだ決められない」', '9人']].map(([k, v]) => (
            <Card key={k} className="p-4"><p className="text-xs text-navy-500">{k}</p><p className="mt-1 text-2xl font-extrabold text-blue-700">{v}</p></Card>
          ))}
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-[1.2fr_1fr]">
          <Card className="p-4">
            <h3 className="font-bold">最も相性の高かった業界の分布</h3>
            {DIST.map(([n, v]) => (
              <div key={n} className="mt-2 flex items-center gap-3 text-sm">
                <span className="w-32 shrink-0">{n}</span>
                <span className="h-3.5 rounded bg-[#2EB4F0]" style={{ width: `${v * 20}px` }} />
                <span>{v}人</span>
              </div>
            ))}
            <p className="mt-3 text-xs text-navy-500">個人名は出さず、授業での振り返り用に集計だけを表示します。</p>
          </Card>
          <Card className="p-4">
            <h3 className="font-bold">面談のきっかけにしたい学生</h3>
            <p className="text-xs text-navy-500">本人が同意した学生のみ表示</p>
            {[['S', '学生S', '業界の希望が「安定」と「成長」で割れている'], ['T', '学生T', '診断後、1週間アプリを開いていない']].map(([i, n, t]) => (
              <div key={i} className="mt-2.5 flex gap-3 rounded-xl border border-[#dfe8f2] p-3">
                <div className="size-10 shrink-0 rounded-[10px] bg-navy-50 text-blue-700 font-extrabold flex items-center justify-center">{i}</div>
                <div><b>{n}</b><p className="text-xs text-navy-600">{t}</p></div>
              </div>
            ))}
          </Card>
        </div>
        <p className="mt-4 text-xs"><a className="underline text-blue-700" href="?stage2=1">第2段階：企業掲載のイメージへ</a>　<a className="underline text-blue-700" href="?stage2=0">閉じる</a></p>
      </div>
    </div>
  )
}
