import { afterLucky, luckyFor, METRICS, onTarget, show, TARGET_KEYS } from '../shared/metrics.ts'
import type { Board, BoardRow, MonthKey, Profile, ResultKey, Settings } from '../shared/types.ts'

export interface Insight {
  tone: 'good' | 'bad' | 'neutral'
  title: string
  text: string
}

export const rowFor = (board: Board | undefined, id: string): BoardRow | null =>
  board ? (board.mine?.id === id ? board.mine : (board.rows.find((r) => r.id === id) ?? null)) : null

/** Plain-language pointers on where the points are, built only from the dealer's own numbers and the public top 10. */
export function insightsFor(profile: Profile, month: MonthKey, board: Board | undefined, settings: Settings): Insight[] {
  const out: Insight[] = []
  const r = profile.results.find((x) => x.month === month)
  if (!r) return out
  const me = rowFor(board, profile.person.id)

  if (me && board) {
    const ahead = [...board.rows].reverse().find((x) => x.rank < me.rank)
    if (me.rank === 1) out.push({ tone: 'good', title: 'You are ranked first', text: `Keep your final score above ${show('finalScore', board.rows[1]?.result.finalScore ?? null)} to stay there.` })
    else if (ahead) {
      const gap = ahead.result.finalScore! - me.result.finalScore!
      out.push({ tone: 'neutral', title: `${gap.toFixed(2)} points to rank ${ahead.rank}`, text: `That is the gap to ${ahead.name}. Open their name in the top 10 to compare stats.` })
    }
  }

  for (const key of TARGET_KEYS) {
    const v = r[key]
    const ok = onTarget(key, v, settings)
    if (ok === false) {
      const t = settings.targets[key]
      const gap = Math.abs(v! - t.value)
      out.push({
        tone: 'bad',
        title: `${METRICS[key].label} is outside the target`,
        text: `${show(key, v)} against a target ${t.better === 'lower' ? 'below' : 'above'} ${show(key, t.value)}. ${t.better === 'lower' ? 'Bring it down' : 'Raise it'} by ${key === 'wheel' ? `${(gap * 100).toFixed(1)} points` : gap.toFixed(2)} or more.`,
      })
    }
  }

  const top = board?.topAverage
  if (top) {
    const gaps = (['bjPod', 'baPod', 'evaluation'] as ResultKey[])
      .map((key) => {
        const mine = r[key]
        const theirs = top[key]
        if (mine === null || theirs === undefined) return null
        const better = METRICS[key].better === 'lower' ? theirs < mine : theirs > mine
        return better ? { key, mine, theirs, share: Math.abs(mine - theirs) / Math.abs(theirs) } : null
      })
      .filter((x) => x !== null)
      .sort((a, b) => b.share - a.share)
    const g = gaps[0]
    if (g) out.push({ tone: 'neutral', title: `Biggest gap to the top 10: ${METRICS[g.key].label}`, text: `Top 10 average is ${show(g.key, g.theirs)}, yours is ${show(g.key, g.mine)}.` })
  }

  const lucky = luckyFor(profile.lucky, month, settings.luckyPerMistake)
  if ((r.mistakes ?? 0) > lucky.cleared) {
    out.push({ tone: 'neutral', title: `${lucky.toNext} lucky points clear one more mistake`, text: `Mistakes counted: ${r.mistakes}. After lucky points: ${afterLucky(r.mistakes, lucky.cleared)}. Extra shifts and covering tables earn points.` })
  }

  const ev = profile.evaluations.find((e) => e.month === month) ?? profile.evaluations[0]
  const missed = ev?.sections.filter((s) => s.weight !== 5).flatMap((s) => s.items.filter((i) => i.ok === false).map((i) => i.name)) ?? []
  if (missed.length) out.push({ tone: 'bad', title: 'From your last evaluation', text: `Not yet met: ${missed.slice(0, 3).join(', ')}.` })

  if (!out.some((o) => o.tone === 'bad')) out.push({ tone: 'good', title: 'All targets met', text: 'Every POD and wheel target is inside the limit this month.' })
  return out.slice(0, 5)
}
