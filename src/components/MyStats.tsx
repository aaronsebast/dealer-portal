import { METRICS } from '../../shared/score.ts'
import type { DealerView, MetricKey } from '../../shared/types.ts'
import { Chip } from './Chip.tsx'
import { Feed } from './Feed.tsx'
import { MistakeLog, StatLayout } from './Layout.tsx'
import { Wheel } from './Wheel.tsx'

const round1 = (n: number) => Math.round(n * 10) / 10

const tip = (key: MetricKey) =>
  key === 'mistakes' ? 'Fewer mistakes' : `Raising your ${METRICS[key].label.replace(/^[TRE]/, (c) => c.toLowerCase())}`

export function MyStats({ view, now }: { view: DealerView; now: number }) {
  const { me, board } = view
  const above = [...board].reverse().find((r) => r.score > me.score)
  const below = board.find((r) => r.score < me.score)
  const room = [...me.metrics].sort((a, b) => b.max - b.points - (a.max - a.points))[0]
  const gain = room ? round1(room.max - room.points) : 0
  const level = view.levels.find((l) => l.level === me.level)
  return (
    <main className="page">
      <section className="hero">
        <Wheel score={me.score} />
        <div className="standing">
          <h1>{me.name}</h1>
          <p className="rank">Rank {me.rank} <span>of {board.length}</span></p>
          <p>
            {above
              ? `${round1(above.score - me.score)} points behind ${above.name} in place ${above.rank}.`
              : below ? `You lead by ${round1(me.score - below.score)} points.` : 'You are in the lead.'}
            {room && gain > 0 && ` ${tip(room.key)} could add up to ${gain} points.`}
          </p>
          <p className="level">
            <Chip level={me.level} size={52} />
            <span><b>{me.level === null ? 'Level not set' : `Level ${me.level}`}</b>{level && `Bonus: ${level.bonus}`}</span>
          </p>
        </div>
      </section>
      <h2 className="on-felt">{view.period}</h2>
      <StatLayout dealer={me} />
      <div className="pair">
        <section className="paper"><h2>Latest updates</h2><Feed events={view.events} now={now} /></section>
        <section className="paper"><h2>Mistakes</h2><MistakeLog dealer={me} /></section>
      </div>
    </main>
  )
}
