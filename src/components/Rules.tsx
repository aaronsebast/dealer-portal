import { formatValue, METRICS } from '../../shared/score.ts'
import type { Rule } from '../../shared/types.ts'

export function Rules({ rules }: { rules: Rule[] }) {
  const total = rules.reduce((s, r) => s + r.weight, 0)
  return (
    <section className="paper rules">
      <h2>How the final score works</h2>
      <p>Each stat earns points between its start and its target. The points add up to 100.</p>
      <table>
        <thead><tr><th>Stat</th><th>Points</th><th>Starts at</th><th>Target</th></tr></thead>
        <tbody>
          {rules.map((r) => (
            <tr key={r.key}>
              <th scope="row">{METRICS[r.key].label}</th>
              <td>{Number(((r.weight / total) * 100).toFixed(1))}</td>
              <td>{formatValue(r.key, r.zero)}</td>
              <td>{formatValue(r.key, r.full)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>If you don't deal a game, its points are shared across your other stats.</p>
    </section>
  )
}
