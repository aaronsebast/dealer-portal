import { motion } from 'motion/react'
import { useState } from 'react'
import type { Action } from '../../shared/actions.ts'
import { luckyFor, onTarget, previousMonth, show } from '../../shared/metrics.ts'
import type { BoardRow, DealerView, MonthKey, PageKey, Profile, PublicStats, ResultKey, StaffView } from '../../shared/types.ts'
import { month as monthText, STAT, t } from '../i18n.ts'
import { rowFor } from '../insights.ts'
import { CompareDrawer, EvaluationView, Feed, HistoryTable, isTarget, LuckyLedger, LuckyMath, Medal, MonthBars, Notices, targetLabel, TopTen, Trend, UrgentBar } from '../ui/blocks.tsx'
import { ClockCell, MonthCell, ScoreCells, StatBoard, Strip } from '../ui/board.tsx'
import { Icon } from '../ui/icons.tsx'
import { Card, Delta, Empty, Num, Pill } from '../ui/kit.tsx'

type Act = (a: Action) => Promise<{ error?: string; password?: string }>

/** A dealer's home: everything that matters this month on one screen. */
export function DealerHome({ view, month, now, act }: { view: DealerView; month: MonthKey; now: number; act: Act }) {
  const [pick, setPick] = useState<BoardRow | null>(null)
  const profile = view.profile
  const ev = profile.evaluations.find((e) => e.month === month)
  const read = (id: string) => act({ type: 'notice.read', id })
  const off = (k: PageKey) => view.hidden.includes(k)
  return (
    <div className="page-grid">
      <UrgentBar notices={view.announcements} meId={view.me.id} now={now} onRead={read} />
      <Strip>
        <ClockCell now={now} />
        <ScoreCells profile={profile} month={month} months={view.months} boards={view.boards} ranked={!off('ranking')} />
        <MonthCell month={month} />
      </Strip>
      <StatBoard profile={profile} month={month} months={view.months} boards={view.boards} settings={view.settings} hidden={view.hidden} />
      <div className="columns span-all">
        {!off('ranking') && (
          <Card title={t('Top 10')} action={<a className="link" href="#ranking">{t('Full ranking')}</a>}>
            <TopTen board={view.boards[month]} meId={view.me.id} onPick={off('topStats') ? undefined : setPick} />
          </Card>
        )}
        {!off('evaluations') && (
          <Card title={t('Evaluation for {month}', { month: monthText(month) })} action={<a className="link" href="#evaluations">{t('Open')}</a>}>
            <EvaluationView evaluation={ev} compact />
          </Card>
        )}
        <div className="stack-side">
          <Card title={t('Notices')} action={<a className="link" href="#notices">{t('All notices')}</a>}>
            <Notices notices={view.announcements.filter((n) => n.priority !== 'urgent' || n.readBy[view.me.id]).slice(0, 2)} now={now} teams={view.teams} meId={view.me.id} onRead={read} />
          </Card>
          <Card title={t('Live updates')}>
            <Feed events={view.feed.slice(0, 6)} now={now} />
          </Card>
        </div>
      </div>
      {pick && <CompareDrawer row={pick} months={view.months} settings={view.settings} onClose={() => setPick(null)} />}
    </div>
  )
}

/** A manager's view of one dealer: everything, including evaluation, hours and lucky points. */
export function DealerProfile({ view, profile, month, now, children }: { view: StaffView; profile: Profile; month: MonthKey; now: number; children?: React.ReactNode }) {
  const ev = profile.evaluations.find((e) => e.month === month)
  const r = profile.results.find((x) => x.month === month)
  const lucky = luckyFor(profile.lucky, month, view.settings.luckyPerMistake)
  const first = profile.person.name.split(' ')[0]!
  return (
    <div className="page-grid">
      {children}
      <Strip>
        <ScoreCells profile={profile} month={month} months={view.months} boards={view.boards} />
        <MonthCell month={month} />
      </Strip>
      <StatBoard profile={profile} month={month} months={view.months} boards={view.boards} settings={view.settings} links={false} />
      <div className="col-main">
        <Trend profile={profile} months={view.months} boards={view.boards} title={t('{name}’s trend', { name: first })} selfLabel={first} />
        <Card title={t('Evaluation for {month}', { month: monthText(month) })}>
          <EvaluationView evaluation={ev} />
        </Card>
        <Card title={t('Every month')}>
          <HistoryTable results={profile.results} settings={view.settings} edited={profile.edited} />
        </Card>
      </div>
      <div className="col-side">
        <Card title={t('Lucky points')}>
          <LuckyMath points={lucky.points} per={view.settings.luckyPerMistake} mistakes={r?.mistakes ?? null} total={r?.totalMistakes ?? null} />
          <LuckyLedger entries={lucky.entries} limit={6} />
        </Card>
        <Card title={t('Live updates')}>
          <Feed events={view.feed.filter((e) => e.dealerId === profile.person.id).slice(0, 8)} now={now} />
        </Card>
      </div>
    </div>
  )
}

const ABOUT: Record<string, () => string> = {
  bjPod: () => t('Your Blackjack POD, as the pit boss records it in your sheet. Lower is better.'),
  baPod: () => t('Your Baccarat POD, as the pit boss records it in your sheet. Lower is better.'),
  wheel: () => t('How accurate your roulette spins are. Higher is better.'),
  mistakes: () => t('Mistakes counts every mistake recorded this month. Total mistakes is what is left after lucky points take some away.'),
  finalScore: () => t('Your final score is worked out in your sheet from table hours, PODs, mistakes, evaluation and wheel accuracy. The ranking uses this number only.'),
}

/** One stat on its own page, this month against the two before it. */
export function StatPage({ view, k, month }: { view: DealerView; k: ResultKey; month: MonthKey }) {
  const profile = view.profile
  const months = view.months.slice(0, 3)
  const oldest = [...months].reverse()
  const r = profile.results.find((x) => x.month === month)
  const prevKey = previousMonth(view.months, month)
  const prev = prevKey ? profile.results.find((x) => x.month === prevKey) : undefined
  const v = r?.[k] ?? null
  const ok = isTarget(k) ? onTarget(k, v, view.settings) : null
  const pub = k !== 'evaluation' && k !== 'hours' && !view.hidden.includes('ranking')
  const showLucky = !view.hidden.includes('lucky')
  const top = (m: MonthKey) => (pub ? (view.boards[m]?.topAverage[k as keyof PublicStats] ?? null) : null)
  const mistakes = k === 'mistakes'
  const rank = rowFor(view.boards[month], view.me.id)?.rank
  return (
    <div className="stat-page">
      <section className={`stat-hero ${ok === null ? '' : ok ? 'good' : 'bad'}`}>
        <div className="stat-hero-main">
          <p className="hero-label">
            {STAT[k]!()}, {monthText(month)}
          </p>
          <p className="stat-hero-value">{v === null ? '–' : <Num value={v} format={(n) => show(k, n)} />}</p>
          <div className="stat-hero-meta">
            {ok !== null && (
              <Pill tone={ok ? 'good' : 'bad'} icon={ok ? 'check' : 'alert'}>
                {ok ? t('On target') : t('Off target')}
              </Pill>
            )}
            {isTarget(k) && <span>{t('Target {target}', { target: targetLabel(k, view.settings) })}</span>}
            {prevKey && (
              <span>
                <Delta value={v !== null && prev?.[k] != null ? (v - prev[k]!) * (k === 'wheel' ? 100 : 1) : null} digits={mistakes ? 0 : k === 'wheel' ? 1 : 2} better={k === 'finalScore' || k === 'wheel' ? 'higher' : 'lower'} suffix={k === 'wheel' ? '%' : ''} /> {t('since {month}', { month: monthText(prevKey, true) })}
              </span>
            )}
            {k === 'finalScore' && rank && (
              <span className="stat-rank">
                {rank <= 3 && <Medal rank={rank} size={20} />}
                {t('Rank {n}', { n: rank })}
              </span>
            )}
          </div>
        </div>
        {mistakes && (
          <div className="stat-hero-side">
            <p className="hero-label">{t('Total mistakes')}</p>
            <p className="stat-hero-value small">{r?.totalMistakes ?? '–'}</p>
            <span>{t('after lucky points')}</span>
          </div>
        )}
      </section>
      <p className="stat-about">{ABOUT[k]?.()}</p>
      <div className="stat-grid">
        <Card title={t('Last 3 months')}>
          <MonthBars k={k} months={months} results={profile.results} settings={view.settings} compare={pub && !mistakes ? oldest.map(top) : undefined} />
        </Card>
        <Card title={t('Month by month')}>
          <div className="scroll">
            <table className="data">
              <thead>
                {mistakes ? (
                  <tr>
                    <th className="left">{t('Month')}</th>
                    <th>{t('Mistakes')}</th>
                    {showLucky && <th>{t('Lucky points')}</th>}
                    {showLucky && <th>{t('Cleared')}</th>}
                    <th>{t('Total mistakes')}</th>
                  </tr>
                ) : (
                  <tr>
                    <th className="left">{t('Month')}</th>
                    <th>{t('You')}</th>
                    {pub && <th>{t('Top 10 average')}</th>}
                    {k === 'finalScore' && pub && <th>{t('Rank')}</th>}
                  </tr>
                )}
              </thead>
              <tbody>
                {months.map((m) => {
                  const row = profile.results.find((x) => x.month === m)
                  if (mistakes) {
                    const l = luckyFor(profile.lucky, m, view.settings.luckyPerMistake)
                    return (
                      <tr key={m} className={m === month ? 'current' : ''}>
                        <th className="left" scope="row">
                          {monthText(m)}
                        </th>
                        <td>{row?.mistakes ?? '–'}</td>
                        {showLucky && <td className="gold-text">{l.points}</td>}
                        {showLucky && <td className="good-text">{l.cleared ? `−${l.cleared}` : '0'}</td>}
                        <td>
                          <b>{row?.totalMistakes ?? '–'}</b>
                        </td>
                      </tr>
                    )
                  }
                  const val = row?.[k] ?? null
                  const okm = onTarget(k, val, view.settings)
                  return (
                    <tr key={m} className={m === month ? 'current' : ''}>
                      <th className="left" scope="row">
                        {monthText(m)}
                      </th>
                      <td className={okm === false ? 'off' : okm ? 'on' : ''}>
                        <b>{show(k, val)}</b>
                      </td>
                      {pub && <td>{show(k, top(m))}</td>}
                      {k === 'finalScore' && pub && <td>{rowFor(view.boards[m], view.me.id)?.rank ?? '–'}</td>}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {mistakes && (
            <p className="muted small table-note">
              {t('Every {n} lucky points clear one mistake.', { n: view.settings.luckyPerMistake })} {showLucky && <a className="link" href="#lucky">{t('How lucky points work')}</a>}
            </p>
          )}
        </Card>
      </div>
    </div>
  )
}

export function Evaluations({ profile, initial }: { profile: Profile; initial: MonthKey }) {
  const list = profile.evaluations
  const [month, setMonth] = useState(list.some((e) => e.month === initial) ? initial : (list[0]?.month ?? initial))
  if (!list.length) return <Empty icon="clipboard" title={t('No evaluations yet')}>{t('Each monthly evaluation tab in the sheet appears here.')}</Empty>
  return (
    <div className="eval-page">
      <nav className="month-tabs" aria-label={t('Evaluation month')}>
        {list.map((e) => (
          <button key={e.month} aria-current={e.month === month ? 'true' : undefined} onClick={() => setMonth(e.month)}>
            <span>{monthText(e.month)}</span>
            {e.score !== null && <Pill tone={e.score >= 85 ? 'good' : e.score >= 70 ? 'neutral' : 'bad'}>{e.score}%</Pill>}
            {e.images.length > 0 && <Icon name="image" size={14} label={t('{n} photos added', { n: e.images.length })} />}
          </button>
        ))}
      </nav>
      <Card title={t('Evaluation for {month}', { month: monthText(month) })}>
        <EvaluationView evaluation={list.find((e) => e.month === month)} />
      </Card>
    </div>
  )
}

export function LuckyPage({ view, month }: { view: DealerView; month: MonthKey }) {
  const per = view.settings.luckyPerMistake
  const s = luckyFor(view.profile.lucky, month, per)
  const r = view.profile.results.find((x) => x.month === month)
  return (
    <div className="page-grid">
      <Card title={t('Lucky points in {month}', { month: monthText(month) })} className="col-main lucky-main">
        <LuckyMath points={s.points} per={per} mistakes={r?.mistakes ?? null} total={r?.totalMistakes ?? null} />
        <h3 className="card-sub">{t('Where your points came from')}</h3>
        <LuckyLedger entries={s.entries} />
      </Card>
      <div className="col-side">
        <Card title={t('How it works')}>
          <ol className="how">
            <li>
              <span>1</span>
              <p>{t('Pit bosses and Scheduling add lucky points when you take an extra shift, cover a break or step in at an emergency table.')}</p>
            </li>
            <li>
              <span>2</span>
              <p>{t('Every {n} lucky points take away 1 mistake.', { n: per })}</p>
            </li>
            <li>
              <span>3</span>
              <p>{t('Example: 48 lucky points and 5 mistakes. 48 ÷ 24 = 2, so total mistakes = 5 − 2 = 3.')}</p>
            </li>
            <li>
              <span>4</span>
              <p>{t('Points count in the month you earn them and start again on the 1st.')}</p>
            </li>
          </ol>
        </Card>
        <Card title={t('Last 3 months')}>
          <ul className="month-list">
            {view.months.slice(0, 3).map((m, i) => {
              const l = luckyFor(view.profile.lucky, m, per)
              return (
                <motion.li key={m} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }}>
                  <span>{monthText(m)}</span>
                  <b className="gold-text">{t('{n} points', { n: l.points })}</b>
                  <span className="muted">{l.cleared ? t('{n} cleared', { n: l.cleared }) : t('None cleared')}</span>
                </motion.li>
              )
            })}
          </ul>
        </Card>
      </div>
    </div>
  )
}
