import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { noticeFor } from '../../shared/actions.ts'
import { METRICS, onTarget, show, TARGET_KEYS } from '../../shared/metrics.ts'
import type { Announcement, Board, BoardRow, EvalImage, Evaluation, FeedEvent, MonthKey, MonthResult, Person, Profile, PublicStats, ResultKey, Settings, TargetKey } from '../../shared/types.ts'
import { ago, dateText, month as monthText, plural, sheetWord, STAT, STAT_SHORT, t } from '../i18n.ts'
import { LineChart, type Series } from './charts.tsx'
import { Icon, type IconName } from './icons.tsx'
import { Avatar, Card, Drawer, Empty, Num, Pill, Segmented } from './kit.tsx'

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
  1: ['#F3DC98', '#D4AF37', '#A47C1B'],
  2: ['#F1F2F5', '#BEC2CB', '#878C99'],
  3: ['#E7B88F', '#B87642', '#83502A'],
}

/** Gold, silver and bronze for the top three: a struck metal disc that catches the light now and then. */
export function Medal({ rank, size = 26, delay = 0 }: { rank: number; size?: number; delay?: number }) {
  const id = useId().replace(/:/g, '')
  if (rank < 1 || rank > 3) return null
  const [hi, mid, lo] = MEDAL[rank as 1 | 2 | 3]
  const name = rank === 1 ? t('Gold medal') : rank === 2 ? t('Silver medal') : t('Bronze medal')
  return (
    <motion.span className="medal" style={{ width: size, height: size }} initial={{ opacity: 0, rotateY: 90 }} animate={{ opacity: 1, rotateY: 0 }} transition={{ duration: 0.6, delay, ease: [0.16, 1, 0.3, 1] }} role="img" aria-label={`${name}, ${t('rank {n}', { n: rank })}`}>
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <defs>
          <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={hi} />
            <stop offset=".5" stopColor={mid} />
            <stop offset="1" stopColor={lo} />
          </linearGradient>
          <clipPath id={`c${id}`}>
            <circle cx="20" cy="20" r="19" />
          </clipPath>
        </defs>
        <circle cx="20" cy="20" r="19" fill={`url(#g${id})`} />
        <circle cx="20" cy="20" r="15.5" fill="none" stroke={lo} strokeOpacity=".55" />
        <text x="20" y="26" textAnchor="middle" fontSize="17" fontWeight="700" fill="#2a1a10">
          {rank}
        </text>
        <g clipPath={`url(#c${id})`}>
          <motion.rect y="-6" width="6" height="54" fill="#fff" opacity=".45" transform="skewX(-20)" initial={{ x: -12 }} animate={{ x: [-12, 66] }} transition={{ delay: delay + 1, duration: 1.1, repeat: Infinity, repeatDelay: 7, ease: 'easeInOut' }} />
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

/** Date, time and table of the evaluated shift. Anything else written above the form is listed after them. */
function ShiftFacts({ e }: { e: Evaluation }) {
  const rest = e.details.filter((d) => !/^(date|time|table)\b/i.test(d.label) || (/^date/i.test(d.label) && !e.date) || (/^table/i.test(d.label) && !e.table))
  const facts: [string, string][] = [
    ...(e.date ? [[t('Date'), dateText(e.date)] as [string, string]] : []),
    ...(e.time ? [[t('Time'), e.time] as [string, string]] : []),
    ...(e.table ? [[t('Table'), e.table] as [string, string]] : []),
    ...rest.map((d) => [sheetWord(d.label), d.value] as [string, string]),
  ]
  if (!facts.length) return null
  return (
    <dl className="shift">
      {facts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

const flagged = (e: Evaluation) => e.sections.flatMap((s) => s.items.filter((i) => i.flag))

/** The evaluation the way it stands in the sheet: every criterion with its tick, note and remark. */
export function EvaluationView({ evaluation: e, compact }: { evaluation: Evaluation | undefined; compact?: boolean }) {
  if (!e) return <Empty icon="clipboard" title={t('No evaluation for this month yet')}>{t('It appears here as soon as your team manager fills in the monthly tab.')}</Empty>
  const warnings = flagged(e)
  const notes = e.sections.some((s) => s.items.some((i) => i.note || i.remark))
  return (
    <div className={`evaluation${compact ? ' compact' : ''}`}>
      <div className="eval-top">
        <p className="eval-score">
          <b>{e.score ?? '–'}%</b>
          <span>{t('Evaluation per shift')}</span>
        </p>
        <ShiftFacts e={e} />
      </div>
      {e.hidden && <Pill tone="warn" icon="eyeOff">{t('Hidden from the dealer')}</Pill>}
      {e.edited && !e.hidden && <Pill tone="brass" icon="edit">{t('Edited by hand')}</Pill>}
      {compact ? (
        <>
          <table className="eval-sum">
            <tbody>
              {e.sections.map((s) => {
                const met = s.items.filter((i) => i.ok).length
                return (
                  <tr key={s.name}>
                    <th scope="row">{sheetWord(s.name)}</th>
                    <td>{s.weight != null ? `${s.weight}%` : ''}</td>
                    <td className={met < s.items.length && s.weight !== 5 ? 'short' : ''}>
                      <b>{t('{a} of {b}', { a: met, b: s.items.length })}</b>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {warnings.map((i) => (
            <p key={i.name} className="eval-warning">
              <b>{i.remark || t('Warning')}</b>
              <span>
                {sheetWord(i.name)}
                {i.note ? `: ${i.note}` : ''}
              </span>
            </p>
          ))}
          {e.images.length > 0 && (
            <p className="eval-photo-note">
              <Icon name="image" size={14} /> {plural(e.images.length, { en: ['{n} photo added', '{n} photos added'], lv: ['{n} foto pievienots', '{n} foto pievienoti'], ru: ['{n} фото добавлено', '{n} фото добавлено', '{n} фото добавлено'] })}
            </p>
          )}
        </>
      ) : (
        <table className={`form${notes ? '' : ' no-notes'}`}>
          {e.sections.map((s) => (
            <tbody key={s.name}>
              <tr className="form-section">
                <th scope="rowgroup" colSpan={2}>
                  {sheetWord(s.name)}
                </th>
                <td>{s.weight != null ? `${s.weight}%` : ''}</td>
                <td>{t('Remarks')}</td>
              </tr>
              {s.items.map((i) => (
                <tr key={i.name} className={i.flag ? 'flag' : ''}>
                  <th scope="row">{sheetWord(i.name)}</th>
                  <td className="form-tick">
                    {i.ok === null ? '–' : (
                      <span className={`tick${i.ok ? ' on' : ' off'}`} role="img" aria-label={i.ok ? t('Met') : t('Not met')}>
                        {i.ok && <Icon name="check" size={14} />}
                      </span>
                    )}
                  </td>
                  <td className="form-note">{i.note}</td>
                  <td className="form-remark">{i.remark && <b>{i.remark}</b>}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      )}
      {!compact && <Photos images={e.images} />}
      {e.comment && (
        <blockquote className="eval-comment">
          <p className="quote-label">{t('Comment from your team manager')}</p>
          {(compact ? e.comment.split('\n\n').slice(0, 1) : e.comment.split('\n\n')).map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </blockquote>
      )}
      {!compact &&
        e.others?.map((o, i) => (
          <div key={i} className="eval-other">
            <h3 className="card-sub">{t('Earlier evaluation this month')}</h3>
            <EvaluationView evaluation={o} />
          </div>
        ))}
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
  if (e.kind === 'lucky' && e.points !== undefined) return t('{points} lucky points', { points: `${e.points > 0 ? '+' : ''}${e.points}` })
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
