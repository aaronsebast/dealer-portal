import { useState } from 'react'
import { luckyFor, monthName, previousMonth } from '../../shared/metrics.ts'
import type { BoardRow, DealerView, MonthKey, Profile, StaffView } from '../../shared/types.ts'
import { rowFor } from '../insights.ts'
import { CompareDrawer, EvaluationView, Feed, HistoryTable, Insights, Kpis, LuckyCard, Notices, ScoreHero, TopTen, Trend } from '../ui/blocks.tsx'
import { Card, Empty, Pill } from '../ui/kit.tsx'

type AnyView = DealerView | StaffView

/** The full picture for one dealer. Dealers see their own; managers open anyone's. */
export function DealerBoard({ view, profile, month, now, self }: { view: AnyView; profile: Profile; month: MonthKey; now: number; self: boolean }) {
  const [pick, setPick] = useState<BoardRow | null>(null)
  const board = view.boards[month]
  const r = profile.results.find((x) => x.month === month)
  const prevKey = previousMonth(view.months, month)
  const prev = prevKey ? profile.results.find((x) => x.month === prevKey) : undefined
  const lucky = luckyFor(profile.lucky, month, view.settings.luckyPerMistake)
  const mine = rowFor(board, profile.person.id)
  const ev = profile.evaluations.find((e) => e.month === month)
  const first = profile.person.name.split(' ')[0]!
  return (
    <div className="page-grid">
      <ScoreHero profile={profile} month={month} months={view.months} boards={view.boards} />
      <Insights profile={profile} month={month} board={board} settings={view.settings} title={self ? 'Where your points are' : `Where ${first}’s points are`} />
      <div className="span-all">
        <Kpis result={r} prev={prev} settings={view.settings} cleared={lucky.cleared} />
      </div>
      <div className="col-main">
        <Trend profile={profile} months={view.months} boards={view.boards} title={self ? 'Your trend' : `${first}’s trend`} selfLabel={self ? 'You' : first} />
        <Card title={`Evaluation for ${monthName(month)}`} action={self ? <a className="link" href="#evaluations">All evaluations</a> : undefined}>
          <EvaluationView evaluation={ev} compact={self} />
        </Card>
        {self ? (
          <Card title="Notices" action={<a className="link" href="#notices">All notices</a>}>
            <Notices notices={view.announcements.slice(0, 2)} now={now} teams={view.teams} />
          </Card>
        ) : (
          <Card title="Every month">
            <HistoryTable results={profile.results} settings={view.settings} />
          </Card>
        )}
      </div>
      <div className="col-side">
        <Card title="Top 10" action={<a className="link" href="#ranking">Full ranking</a>}>
          <TopTen board={board} meId={profile.person.id} onPick={setPick} />
        </Card>
        <LuckyCard profile={profile} month={month} settings={view.settings} />
        <Card title="Live updates">
          <Feed events={view.feed.filter((e) => e.dealerId === profile.person.id || (self && e.dealerId === null)).slice(0, 8)} now={now} />
        </Card>
      </div>
      {pick && <CompareDrawer row={pick} mine={mine} months={view.months} settings={view.settings} onClose={() => setPick(null)} meLabel={self ? 'You' : first} />}
    </div>
  )
}

export function Performance({ view }: { view: DealerView }) {
  return (
    <div className="page-grid">
      <Trend profile={view.profile} months={view.months} boards={view.boards} title="Your trend" />
      <Card title="Month by month" className="span-all">
        <p className="muted small">The same numbers as the Results tab in your sheet. Red marks a stat outside its target.</p>
        <HistoryTable results={view.profile.results} settings={view.settings} />
      </Card>
    </div>
  )
}

export function Evaluations({ profile, initial }: { profile: Profile; initial: MonthKey }) {
  const list = profile.evaluations
  const [month, setMonth] = useState(list.some((e) => e.month === initial) ? initial : (list[0]?.month ?? initial))
  if (!list.length) return <Empty icon="clipboard" title="No evaluations yet">Each monthly evaluation tab in the sheet appears here.</Empty>
  return (
    <div className="eval-page">
      <nav className="month-tabs" aria-label="Evaluation month">
        {list.map((e) => (
          <button key={e.month} aria-current={e.month === month ? 'true' : undefined} onClick={() => setMonth(e.month)}>
            <span>{monthName(e.month)}</span>
            {e.score !== null && <Pill tone={e.score >= 85 ? 'good' : e.score >= 70 ? 'neutral' : 'bad'}>{e.score}%</Pill>}
          </button>
        ))}
      </nav>
      <Card title={`Evaluation for ${monthName(month)}`}>
        <EvaluationView evaluation={list.find((e) => e.month === month)} />
      </Card>
    </div>
  )
}

export function LuckyPage({ view, month }: { view: DealerView; month: MonthKey }) {
  const months = view.months.slice(0, 6)
  return (
    <div className="page-grid">
      <div className="wide">
        <LuckyCard profile={view.profile} month={month} settings={view.settings} full />
      </div>
      <Card title="How it works" className="side">
        <ol className="steps">
          <li>Pit bosses and Scheduling add points when you take an extra shift, cover a break at short notice or step in at an emergency table.</li>
          <li>
            Every {view.settings.luckyPerMistake} points clear one mistake for that month.
          </li>
          <li>Points count in the month they are earned.</li>
        </ol>
      </Card>
      <Card title="Earlier months" className="span-all">
        <ul className="month-list">
          {months.map((m) => {
            const s = luckyFor(view.profile.lucky, m, view.settings.luckyPerMistake)
            return (
              <li key={m}>
                <span>{monthName(m)}</span>
                <b>{s.points} points</b>
                <span className="muted">{s.cleared ? `${s.cleared} cleared` : 'None cleared'}</span>
              </li>
            )
          })}
        </ul>
      </Card>
    </div>
  )
}
