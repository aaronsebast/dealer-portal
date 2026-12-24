import { useState } from 'react'
import type { Role } from '../../shared/types.ts'
import type { Portal } from '../live.ts'
import { Chip } from './Chip.tsx'

export function SignIn({ portal }: { portal: Portal }) {
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (go: () => Promise<string | null>) => {
    setBusy(true)
    setError(await go())
    setBusy(false)
  }
  const demo = (role: Role) => () => run(() => portal.signInDemo(role))
  return (
    <main className="sign-in">
      <div className="fan" aria-hidden="true">{[5, 4, 3, 2, 1].map((l) => <Chip key={l} level={l} size={72} />)}</div>
      <h1>Dealer portal</h1>
      {portal.demo ? (
        <div className="paper">
          <p>This is a demo with made-up dealers. Choose who you want to be.</p>
          <button className="main" disabled={busy} onClick={demo('dealer')}>View as a dealer</button>
          <button className="second" disabled={busy} onClick={demo('pitboss')}>View as a pit boss</button>
          {error && <p role="alert" className="error">{error}</p>}
        </div>
      ) : (
        <form
          className="paper"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            void run(() => portal.signIn(String(data.get('id')), String(data.get('code'))))
          }}
        >
          <label>Dealer ID<input name="id" autoComplete="username" autoCapitalize="none" required /></label>
          <label>Access code<input name="code" type="password" autoComplete="current-password" required /></label>
          {error && <p role="alert" className="error">{error}</p>}
          <button className="main" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
          <p>Forgot your code? Your pit boss can give you a new one.</p>
        </form>
      )}
    </main>
  )
}
