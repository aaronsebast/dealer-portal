import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { noticeFor } from '../../shared/actions.ts'
import { luckyFor, METRICS, onTarget, previousMonth, show, TARGET_KEYS } from '../../shared/metrics.ts'
import type { Announcement, Board, BoardRow, EvalImage, Evaluation, FeedEvent, MonthKey, MonthResult, Person, Profile, PublicStats, ResultKey, Settings, TargetKey } from '../../shared/types.ts'
import { ago, dateText, month as monthText, plural, sheetWord, STAT, STAT_SHORT, t } from '../i18n.ts'
import { rowFor } from '../insights.ts'
import { Bars, Gauge, LineChart, Ring, type Series } from './charts.tsx'
import { Icon, type IconName } from './icons.tsx'
import { Avatar, Card, Delta, Drawer, Empty, Num, Pill, Segmented, useFlash } from './kit.tsx'

const fmt2 = (n: number) => n.toFixed(2)
export const isTarget = (k: ResultKey): k is TargetKey => (TARGET_KEYS as ResultKey[]).includes(k)

/** "< 3.70" or "> 50.0%": the same way the sheet writes its targets. */
export function targetLabel(k: TargetKey, settings: Settings) {
  const tg = settings.targets[k]
  return `${tg.better === 'lower' ? '<' : '>'} ${show(k, tg.value)}`
}

export const STAT_ICON: Record<ResultKey, IconName> = {
  finalScore: 'score',
  bjPod: 'cards',
  baPod: 'cards',
  wheel: 'wheel',
  mistakes: 'alert',
  totalMistakes: 'check',
  evaluation: 'clipboard',
  hours: 'history',
}

/* ── Medals ─────────────────────────────────────────────── */

const MEDAL: Record<1 | 2 | 3, [string, string, string]> = {
  1: ['#FFF1B0', '#E7B93E', '#9C6E12'],
  2: ['#FFFFFF', '#C9CDD6', '#7D8290'],
  3: ['#FFD9B5', '#CC8547', '#7F461C'],
}

/** Gold, silver and bronze for the top three. Swings in, then catches the light now and then. */
export function Medal({ rank, size = 34, delay = 0 }: { rank: number; size?: number; delay?: number }) {
  const id = useId().replace(/:/g, '')
  if (rank < 1 || rank > 3) return null
  const [hi, mid, lo] = MEDAL[rank as 1 | 2 | 3]
  const name = rank === 1 ? t('Gold medal') : rank === 2 ? t('Silver medal') : t('Bronze medal')
  return (
    <motion.span
      className={`medal m${rank}`}
      style={{ width: size, height: size * 1.25 }}
      initial={{ y: -10, rotate: -18, opacity: 0 }}
      animate={{ y: 0, rotate: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 240, damping: 11, delay }}
      role="img"
      aria-label={`${name}, ${t('rank {n}', { n: rank })}`}
    >
      <svg viewBox="0 0 40 50" aria-hidden="true">
        <defs>
          <radialGradient id={`g${id}`} cx="36%" cy="30%" r="75%">
            <stop offset="0" stopColor={hi} />
            <stop offset=".55" stopColor={mid} />
            <stop offset="1" stopColor={lo} />
          </radialGradient>
          <clipPath id={`c${id}`}>
            <circle cx="20" cy="31" r="14.5" />
          </clipPath>
        </defs>
        <path d="M11 0h8l4.5 17h-8z" className="ribbon-a" />
        <path d="M29 0h-8l-4.5 17h8z" className="ribbon-b" />
        <circle cx="20" cy="31" r="15" fill={`url(#g${id})`} stroke={lo} strokeWidth="1.2" />
        <circle cx="20" cy="31" r="11" fill="none" stroke={hi} strokeOpacity=".75" strokeWidth=".9" strokeDasharray="1.6 1.6" />
        <text x="20" y="35.4" textAnchor="middle" fontSize="12.5" fontWeight="800" fill={lo}>
          {rank}
        </text>
        <g clipPath={`url(#c${id})`}>
          <motion.rect y="10" width="7" height="44" fill="#fff" opacity=".6" transform="skewX(-20)" initial={{ x: -10 }} animate={{ x: [-10, 56] }} transition={{ delay: delay + 0.8, duration: 1.1, repeat: Infinity, repeatDelay: 4.2, ease: 'easeInOut' }} />
        </g>
      </svg>
    </motion.span>
  )
}

/** Medal for the top three, a plain number for everyone else. */
export function RankMark({ rank, size = 30, delay }: { rank: number; size?: number; delay?: number }) {
  return rank <= 3 ? <Medal rank={rank} size={size} delay={delay} /> : <span className="rank-n">{rank}</span>
}

/* ── Urgent notices ─────────────────────────────────────── */

/** Red bar at the top of the dealer's home page until they mark the notice as read. */
export function UrgentBar({ notices, meId, now, onRead }: { notices: Announcement[]; meId: string; now: number; onRead: (id: string) => Promise<unknown> }) {
  const list = notices.filter((n) => n.priority === 'urgent' && !n.readBy[meId])
  const [busy, setBusy] = useState<string | null>(null)
  const n = list[0]
  return (
    <AnimatePresence initial>
      {n && (
        <motion.section key={n.id} className="urgent span-all" role="alert" initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, height: 0, marginBottom: 0 }} transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
          <span className="urgent-glow" aria-hidden="true" />
          <span className="urgent-icon" aria-hidden="true">
            <span className="urgent-pulse" />
            <Icon name="alert" size={20} />
          </span>
          <div className="urgent-text">
            <p className="urgent-kicker">
              {t('Urgent notice')}
              {list.length > 1 && <span>{t('{i} of {n}', { i: 1, n: list.length })}</span>}
            </p>
            <h2>{n.title}</h2>
            <p>{n.body}</p>
            <small>
              {n.by}, {ago(n.at, now)}
            </small>
          </div>
          <button
            className="urgent-read"
            disabled={busy === n.id}
            onClick={async () => {
              setBusy(n.id)
              await onRead(n.id)
              setBusy(null)
            }}
          >
            <Icon name="read" size={17} />
            <span>{t('Mark as read')}</span>
          </button>
        </motion.section>
      )}
    </AnimatePresence>
  )
}

/* ── Home: score, rank and tiles ────────────────────────── */

export function HomeHero({ profile, month, months, boards, self = true, ranked = true }: { profile: Profile; month: MonthKey; months: MonthKey[]; boards: Record<MonthKey, Board>; self?: boolean; ranked?: boolean }) {
  const r = profile.results.find((x) => x.month === month)
  const prevKey = previousMonth(months, month)
  const prev = prevKey ? profile.results.find((x) => x.month === prevKey) : undefined
  const board = boards[month]
  const me = rowFor(board, profile.person.id)
  const ahead = me ? ([...(board?.rows ?? [])].reverse().find((x) => x.rank < me.rank) ?? null) : null
  const recent = [...months].sort().filter((m) => m <= month).slice(-3)
  const values = recent.map((m) => profile.results.find((x) => x.month === m)?.finalScore ?? null)
  const top = Math.max(1, ...values.map((v) => v ?? 0))
  const flash = useFlash(r?.finalScore)
  return (
    <section className={`hero span-all${ranked ? '' : ' two'}${flash ? ' flash' : ''}`} aria-label={t('Final score and rank')}>
      <svg className="hero-art" viewBox="0 0 200 200" aria-hidden="true">
        {[96, 78, 60, 34].map((c) => (
          <circle key={c} cx="100" cy="100" r={c} />
        ))}
        {Array.from({ length: 37 }, (_, i) => (
          <line key={i} x1="100" y1="22" x2="100" y2="40" transform={`rotate(${(i * 360) / 37} 100 100)`} />
        ))}
      </svg>
      <div className="hero-block">
        <p className="hero-label">
          {t('Final score')}, {monthText(month)}
        </p>
        <p className="hero-score">{r?.finalScore != null ? <Num value={r.finalScore} format={fmt2} /> : <span className="hero-none">{t('Not scored yet')}</span>}</p>
        {prevKey && (
          <p className="hero-foot">
            <Delta value={r?.finalScore != null && prev?.finalScore != null ? r.finalScore - prev.finalScore : null} /> {t('since {month}', { month: monthText(prevKey, true) })}
          </p>
        )}
      </div>
      {ranked && <div className="hero-block">
        <p className="hero-label">{self ? t('Your rank') : t('Rank in the studio')}</p>
        <div className="hero-rank">
          {me && me.rank <= 3 && <Medal rank={me.rank} size={46} delay={0.3} />}
          <b>{me ? me.rank : '–'}</b>
          <span>{t('of {n}', { n: board?.ranked ?? 0 })}</span>
        </div>
        <p className="hero-foot">
          {me?.rank === 1
            ? (self ? t('You are first in the studio') : t('First in the studio'))
            : ahead && me
              ? t('{gap} points to rank {rank}', { gap: fmt2(ahead.stats.finalScore! - me.stats.finalScore!), rank: ahead.rank })
              : me && me.rank <= 10
                ? t('Inside the top 10')
                : ''}
        </p>
      </div>}
      <div className="hero-block hero-months">
        <p className="hero-label">{t('Last 3 months')}</p>
        <ol>
          {recent.map((m, i) => (
            <li key={m} className={m === month ? 'now' : ''}>
              <small className="col-val">{values[i] === null ? '–' : fmt2(values[i]!)}</small>
              <span className="col">
                <motion.i initial={{ scaleY: 0 }} animate={{ scaleY: values[i] ? values[i]! / top : 0 }} transition={{ duration: 0.7, delay: i * 0.08 }} />
              </span>
              <small>{monthText(m, true)}</small>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

const RANGE: Record<TargetKey, (target: number) => [number, number]> = {
  bjPod: (v) => [v * 0.84, v * 1.16],
  baPod: (v) => [v * 0.86, v * 1.14],
  wheel: () => [0, 1],
}

/** One number on the home page. Green inside the target, red outside it. Opens the stat's own page. */
export function StatTile({ k, value, prev, settings, href, note, delay = 0 }: { k: ResultKey | 'lucky'; value: number | null; prev?: number | null; settings: Settings; href?: string | null; note?: string; delay?: number }) {
  const target = k !== 'lucky' && isTarget(k)
  const ok = target ? onTarget(k, value, settings) : null
  const tone = ok === null ? (k === 'lucky' ? 'gold' : 'plain') : ok ? 'good' : 'bad'
  const label = k === 'lucky' ? t('Lucky points') : STAT[k]!()
  const icon: IconName = k === 'lucky' ? 'clover' : STAT_ICON[k]
  const flash = useFlash(value)
  const format = (n: number) => (k === 'lucky' ? String(Math.round(n)) : show(k, n))
  return (
    <motion.a href={href ?? undefined} className={`tile ${tone}${href ? '' : ' static'}${flash ? ' flash' : ''}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}>
      <header>
        <span className="tile-icon">
          <Icon name={icon} size={17} />
        </span>
        <span className="tile-label">{label}</span>
      </header>
      <div className="tile-main">
        <p className="tile-value">{value === null ? '–' : <Num value={value} format={format} />}</p>
        {ok !== null && (
          <span className={`chip ${tone}`}>
            <Icon name={ok ? 'check' : 'alert'} size={12} />
            {ok ? t('On target') : t('Off target')}
          </span>
        )}
      </div>
      {target && (() => {
        const tg = settings.targets[k]
        const [min, max] = RANGE[k](tg.value)
        return <Gauge value={value} target={tg.value} better={tg.better} min={min} max={max} label={`${label} ${value === null ? '–' : format(value)}, ${targetLabel(k, settings)}`} />
      })()}
      <footer>
        <span>{target ? t('Target {target}', { target: targetLabel(k, settings) }) : note}</span>
        {k !== 'lucky' && prev !== undefined && (
          <Delta value={value !== null && prev !== null ? (value - prev) * (k === 'wheel' ? 100 : 1) : null} digits={k === 'mistakes' || k === 'totalMistakes' ? 0 : k === 'wheel' ? 1 : 2} better={METRICS[k].better ?? 'higher'} suffix={k === 'wheel' ? '%' : ''} />
        )}
      </footer>
    </motion.a>
  )
}

/** The six tiles a dealer sees first. */
export function StatTiles({ profile, month, months, settings, links = true, lucky: showLucky = true }: { profile: Profile; month: MonthKey; months: MonthKey[]; settings: Settings; links?: boolean; lucky?: boolean }) {
  const r = profile.results.find((x) => x.month === month)
  const prevKey = previousMonth(months, month)
  const p = prevKey ? profile.results.find((x) => x.month === prevKey) : undefined
  const lucky = luckyFor(profile.lucky, month, settings.luckyPerMistake)
  const v = (k: ResultKey) => r?.[k] ?? null
  const pv = (k: ResultKey) => (prevKey ? (p?.[k] ?? null) : undefined)
  const link = (page: string) => (links ? `#${page}` : null)
  return (
    <div className={`tiles span-all${showLucky ? '' : ' five'}`}>
      <StatTile k="bjPod" value={v('bjPod')} prev={pv('bjPod')} settings={settings} href={link('stat-bjPod')} delay={0.02} />
      <StatTile k="baPod" value={v('baPod')} prev={pv('baPod')} settings={settings} href={link('stat-baPod')} delay={0.06} />
      <StatTile k="wheel" value={v('wheel')} prev={pv('wheel')} settings={settings} href={link('stat-wheel')} delay={0.1} />
      <StatTile k="mistakes" value={v('mistakes')} prev={pv('mistakes')} settings={settings} href={link('stat-mistakes')} note={t('All this month')} delay={0.14} />
      <StatTile k="totalMistakes" value={v('totalMistakes')} prev={pv('totalMistakes')} settings={settings} href={link('stat-mistakes')} note={showLucky && lucky.cleared ? `${v('mistakes') ?? '–'} − ${lucky.cleared} ${t('cleared')}` : t('After lucky points')} delay={0.18} />
      {showLucky && <StatTile k="lucky" value={lucky.points} settings={settings} href={link('lucky')} note={lucky.cleared ? t('{n} mistakes cleared', { n: lucky.cleared }) : t('{n} more to clear one mistake', { n: lucky.toNext })} delay={0.22} />}
    </div>
  )
}

/* ── One stat over three months ─────────────────────────── */

/** Three months side by side, with the target drawn across. */
export function MonthBars({ k, months, results, settings, compare }: { k: ResultKey; months: MonthKey[]; results: MonthResult[]; settings: Settings; compare?: (number | null)[] }) {
  const oldest = [...months].reverse()
  const values = oldest.map((m) => results.find((r) => r.month === m)?.[k] ?? null)
  const target = isTarget(k) ? settings.targets[k].value : null
  const max = Math.max(...values.map((v) => v ?? 0), target ?? 0, ...(compare ?? []).map((v) => v ?? 0)) * 1.18 || 1
  const pct = (v: number) => `${Math.max(1.5, (v / max) * 100)}%`
  return (
    <div className="mbars" role="img" aria-label={`${STAT[k]!()}: ${oldest.map((m, i) => `${monthText(m)} ${show(k, values[i] ?? null)}`).join(', ')}`}>
      <div className="mbars-plot">
        {target !== null && (
          <div className="mbars-target" style={{ bottom: pct(target) }}>
            <span>{t('Target {target}', { target: targetLabel(k as TargetKey, settings) })}</span>
          </div>
        )}
        {oldest.map((m, i) => {
          const v = values[i] ?? null
          const ok = isTarget(k) ? onTarget(k, v, settings) : null
          const c = compare?.[i] ?? null
          return (
            <div key={m} className={`mbar-col${i === oldest.length - 1 ? ' now' : ''}`}>
              {v !== null && (
                <motion.div className={`mbar ${ok === null ? 'plain' : ok ? 'good' : 'bad'}`} initial={{ height: 0 }} animate={{ height: pct(v) }} transition={{ duration: 0.8, delay: i * 0.1, ease: [0.16, 1, 0.3, 1] }}>
                  <span className={`mbar-val${v / max > 0.22 ? ' in' : ''}`}>{show(k, v)}</span>
                </motion.div>
              )}
              {c !== null && <span className="mbar-top" style={{ bottom: pct(c) }} title={`${t('Top 10 average')}: ${show(k, c)}`} />}
            </div>
          )
        })}
      </div>
      <div className="mbars-axis">
        {oldest.map((m) => (
          <span key={m}>{monthText(m)}</span>
        ))}
      </div>
      {compare && (
        <p className="mbars-key">
          <i className="key-top" /> {t('Top 10 average')}
          {target !== null && (
            <>
              <i className="key-target" /> {t('Target')}
            </>
          )}
        </p>
      )}
    </div>
  )
}

/* ── Lucky points ───────────────────────────────────────── */

/** The lucky points sum, written out: points ÷ 24 = mistakes cleared, then mistakes − cleared = total. */
export function LuckyMath({ points, per, mistakes, total }: { points: number; per: number; mistakes: number | null; total: number | null }) {
  const cleared = Math.floor(points / per)
  const progress = points % per
  const step = (value: React.ReactNode, label: string, tone = '', delay = 0) => (
    <motion.div className={`lm-box ${tone}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay, duration: 0.4 }}>
      <b>{value}</b>
      <small>{label}</small>
    </motion.div>
  )
  return (
    <div className="lucky-math">
      <div className="lm-row">
        {step(points, t('lucky points'), 'gold')}
        <span className="lm-op">÷</span>
        {step(per, t('points for 1 mistake'), '', 0.08)}
        <span className="lm-op">=</span>
        {step(cleared, t('mistakes cleared'), 'good', 0.16)}
      </div>
      <div className="lm-row">
        {step(mistakes ?? '–', t('mistakes'), 'bad', 0.24)}
        <span className="lm-op">−</span>
        {step(cleared, t('cleared'), 'good', 0.32)}
        <span className="lm-op">=</span>
        {step(total ?? '–', t('total mistakes'), 'strong', 0.4)}
      </div>
      <div className="lm-progress">
        <p>
          <b>{t('{n} more points', { n: per - progress })}</b> {t('clear the next mistake')}
        </p>
        <div className="segments" role="img" aria-label={t('{a} of {b} points towards the next mistake', { a: progress, b: per })}>
          {Array.from({ length: per }, (_, i) => (
            <motion.i key={i} className={i < progress ? 'on' : ''} initial={{ scaleY: 0.3, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ delay: 0.45 + i * 0.015 }} />
          ))}
        </div>
        <small>
          {progress} / {per}
        </small>
      </div>
    </div>
  )
}

export function LuckyLedger({ entries, limit }: { entries: Profile['lucky']; limit?: number }) {
  if (!entries.length) return <p className="muted">{t('No lucky points this month yet.')}</p>
  return (
    <ul className="ledger">
      {(limit ? entries.slice(0, limit) : entries).map((e) => (
        <li key={e.id}>
          <span className={`ledger-pts ${e.points < 0 ? 'bad' : ''}`}>
            {e.points > 0 ? '+' : ''}
            {e.points}
          </span>
          <div>
            <b>{t(e.reason)}</b>
            <small>
              {dateText(e.date)}, {t('added by {name}', { name: e.by })}
            </small>
          </div>
        </li>
      ))}
    </ul>
  )
}

/* ── Evaluation, with the photos a team manager adds ────── */

function Lightbox({ images, start, onClose }: { images: EvalImage[]; start: number; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [i, setI] = useState(start)
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal()
  }, [])
  const go = (d: number) => setI((x) => (x + d + images.length) % images.length)
  const img = images[i]!
  return (
    <dialog
      ref={ref}
      className="lightbox"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') go(1)
        if (e.key === 'ArrowLeft') go(-1)
      }}
      aria-label={t('Photo {i} of {n}', { i: i + 1, n: images.length })}
    >
      <AnimatePresence mode="wait">
        <motion.figure key={i} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <img src={img.src} alt={img.caption || t('Photo {i} of {n}', { i: i + 1, n: images.length })} />
          <figcaption>
            {img.caption && <span>{img.caption}</span>}
            <small>{t('Photo {i} of {n}', { i: i + 1, n: images.length })}</small>
          </figcaption>
        </motion.figure>
      </AnimatePresence>
      {images.length > 1 && (
        <>
          <button className="lb-nav prev" onClick={() => go(-1)} aria-label={t('Previous photo')}>
            <Icon name="chevronLeft" size={22} />
          </button>
          <button className="lb-nav next" onClick={() => go(1)} aria-label={t('Next photo')}>
            <Icon name="chevron" size={22} />
          </button>
        </>
      )}
      <button className="lb-close icon-btn" onClick={() => ref.current?.close()} aria-label={t('Close')}>
        <Icon name="close" />
      </button>
    </dialog>
  )
}

export function Photos({ images }: { images: EvalImage[] }) {
  const [open, setOpen] = useState<number | null>(null)
  if (!images.length) return null
  return (
    <div className="photos">
      <p className="photos-title">
        <Icon name="image" size={16} />
        {plural(images.length, { en: ['{n} photo from your team manager', '{n} photos from your team manager'], lv: ['{n} foto no komandas vadītāja', '{n} foto no komandas vadītāja'], ru: ['{n} фото от тимлида', '{n} фото от тимлида', '{n} фото от тимлида'] })}
      </p>
      <ul>
        {images.map((img, i) => (
          <motion.li key={img.src + i} className={img.hidden ? 'is-hidden' : ''} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }}>
            <button onClick={() => setOpen(i)} aria-label={`${t('Open photo')} ${i + 1}${img.caption ? `: ${img.caption}` : ''}`}>
              <img src={img.src} alt="" loading="lazy" />
              {img.caption && <span>{img.caption}</span>}
            </button>
          </motion.li>
        ))}
      </ul>
      {open !== null && <Lightbox images={images} start={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

export function EvaluationView({ evaluation, compact }: { evaluation: Evaluation | undefined; compact?: boolean }) {
  if (!evaluation) return <Empty icon="clipboard" title={t('No evaluation for this month yet')}>{t('It appears here as soon as your team manager fills in the monthly tab.')}</Empty>
  return (
    <div className={`evaluation${compact ? ' compact' : ''}`}>
      <div className="eval-top">
        <Ring value={evaluation.score ?? 0} max={100} size={compact ? 92 : 116}>
          <b>{evaluation.score ?? '–'}</b>
          <small>%</small>
        </Ring>
        <div>
          <p className="eval-title">{t('Evaluation per shift')}</p>
          {evaluation.hidden && <Pill tone="warn" icon="eyeOff">{t('Hidden from the dealer')}</Pill>}
          {evaluation.edited && !evaluation.hidden && <Pill tone="brass" icon="edit">{t('Edited by hand')}</Pill>}
          {evaluation.details.length > 0 && (
            <dl>
              {evaluation.details.map((d) => (
                <div key={d.label}>
                  <dt>{sheetWord(d.label)}</dt>
                  <dd>{d.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {compact && evaluation.images.length > 0 && (
            <p className="eval-photo-note">
              <Icon name="image" size={14} /> {plural(evaluation.images.length, { en: ['{n} photo added', '{n} photos added'], lv: ['{n} foto pievienots', '{n} foto pievienoti'], ru: ['{n} фото добавлено', '{n} фото добавлено', '{n} фото добавлено'] })}
            </p>
          )}
        </div>
      </div>
      <ul className="eval-sections">
        {evaluation.sections.map((s) => {
          const met = s.items.filter((i) => i.ok).length
          return (
            <li key={s.name}>
              <div className="eval-row">
                <span>{sheetWord(s.name)}</span>
                <span className="eval-weight">{s.weight != null ? `${s.weight}%` : ''}</span>
                <b>{t('{a} of {b}', { a: met, b: s.items.length })}</b>
              </div>
              <div className="eval-track" aria-hidden="true">
                <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: s.items.length ? met / s.items.length : 0 }} transition={{ duration: 0.8 }} />
              </div>
              {!compact && (
                <ul className="eval-items">
                  {s.items.map((i) => (
                    <li key={i.name} className={i.ok ? 'ok' : i.ok === false ? 'no' : ''}>
                      <Icon name={i.ok ? 'check' : 'cross'} size={15} label={i.ok ? t('Met') : t('Not met')} />
                      <span>{sheetWord(i.name)}</span>
                      {i.note && <em>{i.note}</em>}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
      {!compact && <Photos images={evaluation.images} />}
      {evaluation.comment && (
        <blockquote className="eval-comment">
          <p className="quote-label">{t('From your team manager')}</p>
          {(compact ? evaluation.comment.split('\n\n').slice(0, 1) : evaluation.comment.split('\n\n')).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </blockquote>
      )}
    </div>
  )
}

/* ── Tables, feed and notices ───────────────────────────── */

export const HISTORY_COLS: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'totalMistakes', 'evaluation', 'hours']

export function HistoryTable({ results, settings, cols = HISTORY_COLS, edited }: { results: MonthResult[]; settings: Settings; cols?: ResultKey[]; edited?: Profile['edited'] }) {
  if (!results.length) return <Empty icon="list" title={t('No months yet')}>{t('The Results tab has no month rows yet.')}</Empty>
  return (
    <div className="scroll">
      <table className="data history">
        <thead>
          <tr>
            <th scope="col" className="left name">
              {t('Month')}
            </th>
            {cols.map((k) => (
              <th key={k} scope="col">
                {STAT_SHORT[k]!()}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {results.map((r) => (
            <tr key={r.month}>
              <th scope="row" className="left name">
                {monthText(r.month)}
              </th>
              {cols.map((k) => {
                const ok = onTarget(k, r[k], settings)
                const changed = edited?.[r.month]?.includes(k)
                return (
                  <td key={k} className={`${ok === false ? 'off' : ok ? 'on' : ''}${changed ? ' edited' : ''}`} title={changed ? t('Edited by an operations manager') : undefined}>
                    {k === 'finalScore' ? <b>{show(k, r[k])}</b> : show(k, r[k])}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Update lines, written in the reader's language from what changed. */
export function feedText(e: FeedEvent): string {
  if (e.kind === 'stat' && e.metric) {
    const name = STAT[e.metric]?.() ?? e.metric
    return e.from === null || e.from === undefined ? t('{stat} is now {to}', { stat: name, to: show(e.metric, e.to ?? null) }) : t('{stat}: {from} to {to}', { stat: name, from: show(e.metric, e.from), to: show(e.metric, e.to ?? null) })
  }
  if (e.kind === 'lucky' && e.points !== undefined) return t('{points} lucky points: {reason}', { points: `${e.points > 0 ? '+' : ''}${e.points}`, reason: t(e.reason ?? '') })
  if (e.kind === 'notice' && e.title) return t('New notice: {title}', { title: e.title })
  if (e.kind === 'rules') return t('The rules or targets were updated')
  return t(e.text)
}

export function Feed({ events, now, names, empty }: { events: FeedEvent[]; now: number; names?: boolean; empty?: string }) {
  if (!events.length) return <p className="muted">{empty ?? t('Changes appear here the moment the sheet updates.')}</p>
  return (
    <ul className="feed">
      {events.map((e) => (
        <motion.li key={e.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          <i className={`dot ${e.tone}`} aria-hidden="true" />
          <p>
            {names && e.dealerId && <b>{e.name}: </b>}
            {feedText(e)}
          </p>
          <time>{ago(e.at, now)}</time>
        </motion.li>
      ))}
    </ul>
  )
}

function audienceText(n: Announcement, teams: { id: string; name: string }[]) {
  if (n.audience === 'all') return t('Everyone')
  if (n.audience === 'people') return t('Selected people')
  return teams.find((x) => x.id === n.audience)?.name ?? t('Team')
}

/** Who a notice reached, and who has read it. Managers only. */
function Receipts({ notice, people }: { notice: Announcement; people: Person[] }) {
  const [open, setOpen] = useState(false)
  const to = people.filter((p) => p.active && p.id !== notice.byId && noticeFor(notice, p))
  const read = to.filter((p) => notice.readBy[p.id])
  const share = to.length ? read.length / to.length : 0
  return (
    <div className="receipts">
      <button className="receipts-sum" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="receipts-bar" aria-hidden="true">
          <motion.i initial={{ scaleX: 0 }} animate={{ scaleX: share }} transition={{ duration: 0.6 }} />
        </span>
        <span>{t('Read by {a} of {b}', { a: read.length, b: to.length })}</span>
        <Icon name="chevronDown" size={14} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="receipts-list" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <div>
              <b>{t('Read')}</b>
              <p>{read.length ? read.map((p) => p.name).join(', ') : t('Nobody yet')}</p>
            </div>
            <div>
              <b>{t('Not read yet')}</b>
              <p>{to.length - read.length ? to.filter((p) => !notice.readBy[p.id]).map((p) => p.name).join(', ') : t('Everyone has read it')}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

export function Notices({
  notices,
  now,
  teams,
  meId,
  people,
  onRead,
  onDelete,
  canDelete,
}: {
  notices: Announcement[]
  now: number
  teams: { id: string; name: string }[]
  meId?: string
  people?: Person[]
  onRead?: (id: string) => Promise<unknown>
  onDelete?: (id: string) => void
  canDelete?: (n: Announcement) => boolean
}) {
  if (!notices.length) return <Empty icon="megaphone" title={t('No notices')}>{t('Notices from managers will show here.')}</Empty>
  return (
    <ul className="notices">
      {notices.map((n) => {
        const unread = meId && onRead && !n.readBy[meId]
        return (
          <motion.li key={n.id} layout className={`${n.priority === 'urgent' ? 'urgent-item' : ''}${n.pinned ? ' pinned' : ''}${unread ? ' unread' : ''}`}>
            <header>
              <h3>{n.title}</h3>
              {n.priority === 'urgent' && (
                <Pill tone="bad" icon="alert">
                  {t('Urgent')}
                </Pill>
              )}
              {n.pinned && (
                <Pill tone="brass" icon="pin">
                  {t('Pinned')}
                </Pill>
              )}
            </header>
            <p>{n.body}</p>
            <footer>
              <span>
                {n.by}, {ago(n.at, now)}
              </span>
              <span>{audienceText(n, teams)}</span>
              {meId && onRead && (unread ? (
                <button className="link" onClick={() => onRead(n.id)}>
                  <Icon name="read" size={15} /> {t('Mark as read')}
                </button>
              ) : (
                <span className="read-mark">
                  <Icon name="read" size={15} /> {t('Read')}
                </span>
              ))}
              {onDelete && canDelete?.(n) && (
                <button className="link danger" onClick={() => onDelete(n.id)}>
                  {t('Remove')}
                </button>
              )}
            </footer>
            {people && <Receipts notice={n} people={people} />}
          </motion.li>
        )
      })}
    </ul>
  )
}

/* ── Ranking blocks ─────────────────────────────────────── */

export function TopTen({ board, meId, onPick, limit = 10 }: { board: Board | undefined; meId?: string; onPick?: (row: BoardRow) => void; limit?: number }) {
  if (!board?.rows.length) return <Empty icon="trophy" title={t('No ranking yet')}>{t('The ranking starts when final scores arrive from the sheets.')}</Empty>
  const rows = board.rows.slice(0, limit)
  const mine = board.mine && !rows.some((r) => r.id === board.mine!.id) ? board.mine : null
  const line = (r: BoardRow, k: number) => (
    <motion.li key={r.id} layout transition={{ type: 'spring', stiffness: 260, damping: 30 }} className={r.id === meId ? 'me' : ''}>
      <button onClick={() => onPick?.(r)} disabled={!onPick} aria-label={t('{name}, rank {rank}. See their stats', { name: r.name, rank: r.rank })}>
        <span className="rank-cell">
          <RankMark rank={r.rank} size={26} delay={k * 0.08} />
        </span>
        <Avatar name={r.name} size={34} me={r.id === meId} />
        <span className="who">
          <b>{r.name}</b>
          <small>{r.id === meId ? t('You') : (r.teamName ?? '')}</small>
        </span>
        <span className="score">
          <Num value={r.stats.finalScore!} format={fmt2} />
        </span>
        <Icon name="chevron" size={16} />
      </button>
    </motion.li>
  )
  return (
    <ol className="topten">
      {rows.map(line)}
      {mine && (
        <>
          <li className="gap" aria-hidden="true">
            <span />
          </li>
          {line(mine, rows.length)}
        </>
      )}
    </ol>
  )
}

const PUBLIC_ORDER: (keyof PublicStats)[] = ['bjPod', 'baPod', 'wheel', 'mistakes', 'totalMistakes']

/**
 * What anyone may see about a top 10 dealer: final score, both PODs, wheel
 * accuracy and mistakes. No evaluation, hours or lucky points, and no comparison.
 */
export function CompareDrawer({ row, months, settings, onClose, children }: { row: BoardRow; months: MonthKey[]; settings: Settings; onClose: () => void; children?: React.ReactNode }) {
  const oldest = [...months].reverse()
  const series: Series[] = useMemo(() => [{ name: row.name.split(' ')[0]!, tone: 'top', values: row.trend }], [row])
  return (
    <Drawer
      onClose={onClose}
      title={
        <div className="compare-head">
          {row.rank <= 3 ? <Medal rank={row.rank} size={40} delay={0.15} /> : <Avatar name={row.name} size={46} />}
          <div>
            <h2>{row.name}</h2>
            <p>
              {t('Rank {n}', { n: row.rank })}
              {row.teamName ? `, ${row.teamName}` : ''}
            </p>
          </div>
        </div>
      }
    >
      <div className="compare-score">
        <span>{t('Final score')}</span>
        <b>
          <Num value={row.stats.finalScore ?? 0} format={fmt2} />
        </b>
      </div>
      <ul className="public-stats">
        {PUBLIC_ORDER.map((k, i) => {
          const v = row.stats[k]
          const ok = isTarget(k) ? onTarget(k, v, settings) : null
          return (
            <motion.li key={k} className={ok === null ? '' : ok ? 'good' : 'bad'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i }}>
              <span>{STAT[k]!()}</span>
              <b>{show(k, v)}</b>
              {isTarget(k) && <small>{t('Target {target}', { target: targetLabel(k, settings) })}</small>}
            </motion.li>
          )
        })}
      </ul>
      {oldest.length > 1 && (
        <>
          <h3 className="drawer-sub">{t('Final score by month')}</h3>
          <LineChart labels={oldest.map((m) => monthText(m, true))} series={series} height={190} format={fmt2} label={t('Final score by month')} />
        </>
      )}
      {children ?? (
        <p className="privacy-note">
          <Icon name="lock" size={14} />
          {t('Only these numbers are shared for the top 10. Evaluations, hours and lucky points stay private.')}
        </p>
      )}
    </Drawer>
  )
}

/* ── Manager pieces ─────────────────────────────────────── */

const TREND_KEYS: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'evaluation']

export function Trend({ profile, months, boards, title, selfLabel }: { profile: Profile; months: MonthKey[]; boards: Record<MonthKey, Board>; title?: string; selfLabel?: string }) {
  const [key, setKey] = useState<ResultKey>('finalScore')
  const oldest = [...months].reverse()
  const scale = key === 'wheel' ? 100 : 1
  const pick = (v: number | null | undefined) => (v === null || v === undefined ? null : v * scale)
  const pub = key !== 'evaluation' && key !== 'hours'
  const series: Series[] = [
    { name: selfLabel ?? t('You'), tone: 'you', values: oldest.map((m) => pick(profile.results.find((r) => r.month === m)?.[key])) },
    ...(pub ? [{ name: t('Top 10 average'), tone: 'top' as const, values: oldest.map((m) => pick(boards[m]?.topAverage[key as keyof PublicStats])) }] : []),
    ...(pub ? [{ name: t('Studio average'), tone: 'context' as const, values: oldest.map((m) => pick(boards[m]?.companyAverage[key as keyof PublicStats])) }] : []),
  ]
  return (
    <Card title={title ?? t('Trend')} className="trend" action={<Segmented label={t('Stat to show')} value={key} onChange={setKey} options={TREND_KEYS.map((k) => ({ value: k, label: STAT_SHORT[k]!() }))} />}>
      <LineChart labels={oldest.map((m) => monthText(m, true))} series={series} format={(n) => (key === 'wheel' ? `${n.toFixed(1)}%` : n.toFixed(2))} label={STAT[key]!()} />
      {METRICS[key].better === 'lower' && <p className="chart-note">{t('Lower is better for {stat}.', { stat: STAT[key]!() })}</p>}
    </Card>
  )
}

export function TeamBars({ rows, format, label }: { rows: { label: string; value: number | null; note?: string; highlight?: boolean }[]; format: (n: number) => string; label: string }) {
  return <Bars rows={rows} format={format} label={label} />
}
