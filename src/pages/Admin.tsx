import { useMemo, useState } from 'react'
import { ROLE_NAMES, sheetIdFrom, type Action } from '../../shared/actions.ts'
import { luckyFor, monthName } from '../../shared/metrics.ts'
import type { Person, Role, Settings, StaffView, Team, View } from '../../shared/types.ts'
import type { Portal } from '../portal.ts'
import type { ThemePref } from '../theme.ts'
import { Notices } from '../ui/blocks.tsx'
import { Icon } from '../ui/icons.tsx'
import { ago, Avatar, Button, Card, copyText, dateText, Empty, Field, Modal, Pill, Segmented, useToast } from '../ui/kit.tsx'
import { ChangePassword } from './Login.tsx'

type Act = Portal['act']

function useRun(act: Act) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = async (action: Action, ok?: string) => {
    setBusy(true)
    setError(null)
    const res = await act(action)
    setBusy(false)
    if (res.error) {
      setError(res.error)
      return null
    }
    if (ok) toast({ title: ok, tone: 'good' })
    return res
  }
  return { run, busy, error, setError }
}

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="form-error" role="alert">
      <Icon name="alert" size={16} />
      {error}
    </p>
  ) : null
}

function Confirm({ title, text, action, danger, onYes, onClose }: { title: string; text: string; action: string; danger?: boolean; onYes: () => Promise<unknown>; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="modal-actions">
        <Button kind="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          kind={danger ? 'danger' : 'primary'}
          busy={busy}
          onClick={async () => {
            setBusy(true)
            await onYes()
            setBusy(false)
            onClose()
          }}
        >
          {action}
        </Button>
      </div>
    </Modal>
  )
}

function PasswordReveal({ id, name, password, onClose }: { id: string; name: string; password: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  return (
    <Modal title="Temporary password" onClose={onClose}>
      <p>
        Give this to {name} in person. They sign in with <b>{id}</b> and choose their own password straight away. It is shown only once.
      </p>
      <div className="secret">
        <code>{password}</code>
        <Button kind="secondary" icon="copy" onClick={async () => setCopied(await copyText(`${id} ${password}`))}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div className="modal-actions">
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  )
}

// People and teams

interface PersonForm {
  id: string
  name: string
  role: Role
  teamId: string
  sheet: string
  active: boolean
}

function PersonModal({ view, act, person, onClose }: { view: StaffView; act: Act; person: Person | null; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const [form, setForm] = useState<PersonForm>(
    person
      ? { id: person.id, name: person.name, role: person.role, teamId: person.teamId ?? '', sheet: person.sheetId ? `https://docs.google.com/spreadsheets/d/${person.sheetId}/edit` : '', active: person.active }
      : { id: '', name: '', role: 'dealer', teamId: view.teams[0]?.id ?? '', sheet: '', active: true },
  )
  const [secret, setSecret] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const set = (patch: Partial<PersonForm>) => setForm((f) => ({ ...f, ...patch }))
  if (secret) return <PasswordReveal id={form.id.toUpperCase()} name={form.name} password={secret} onClose={onClose} />
  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    const body = { id: form.id, name: form.name, role: form.role, teamId: form.role === 'om' ? null : form.teamId || null, sheetId: form.role === 'dealer' ? form.sheet : null }
    if (person) {
      if (await run({ type: 'person.update', person: { ...body, active: form.active } }, `Saved ${form.name}`)) onClose()
    } else {
      const res = await run({ type: 'person.create', person: body }, `Added ${form.name}`)
      if (res?.password) setSecret(res.password)
      else if (res) onClose()
    }
  }
  return (
    <Modal title={person ? `Edit ${person.name}` : 'Add a person'} onClose={onClose}>
      <form onSubmit={save} className="form-grid">
        <Field label="ID" hint="As on their sheet, like GP-27">
          {(id) => <input id={id} value={form.id} onChange={(e) => set({ id: e.target.value })} disabled={!!person} required autoCapitalize="characters" spellCheck={false} />}
        </Field>
        <Field label="Full name">{(id) => <input id={id} value={form.name} onChange={(e) => set({ name: e.target.value })} required />}</Field>
        <Field label="Role">
          {(id) => (
            <select id={id} value={form.role} onChange={(e) => set({ role: e.target.value as Role })}>
              {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAMES[r]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {form.role !== 'om' && (
          <Field label="Team">
            {(id) => (
              <select id={id} value={form.teamId} onChange={(e) => set({ teamId: e.target.value })}>
                <option value="">No team</option>
                {view.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {form.role === 'dealer' && (
          <div className="full">
            <Field label="Google Sheet link" hint="Paste the address of this dealer’s own sheet. The sync reads it every minute.">
              {(id) => <input id={id} value={form.sheet} onChange={(e) => set({ sheet: e.target.value })} placeholder="https://docs.google.com/spreadsheets/d/…" inputMode="url" />}
            </Field>
          </div>
        )}
        {person && (
          <label className="check full">
            <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>
              Account active
              <small>Turning it off signs them out and removes them from the ranking.</small>
            </span>
          </label>
        )}
        <div className="full">
          <ErrorLine error={error} />
        </div>
        <div className="modal-actions full">
          {person && (
            <Button type="button" kind="ghost" icon="key" onClick={() => setConfirmReset(true)}>
              Reset password
            </Button>
          )}
          <Button type="button" kind="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            {person ? 'Save changes' : 'Add person'}
          </Button>
        </div>
      </form>
      {confirmReset && person && (
        <Confirm
          title="Reset password?"
          text={`${person.name} is signed out everywhere and gets a new temporary password.`}
          action="Reset password"
          onYes={async () => {
            const res = await run({ type: 'person.reset', id: person.id }, `Password reset for ${person.name}`)
            if (res?.password) setSecret(res.password)
          }}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </Modal>
  )
}

function ImportModal({ view, act, onClose }: { view: StaffView; act: Act; onClose: () => void }) {
  const [text, setText] = useState('')
  const [done, setDone] = useState<{ id: string; name: string; password?: string; error?: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const rows = useMemo(
    () =>
      text
        .split('\n')
        .map((l) => l.split(/\t|,/).map((c) => c.trim()))
        .filter((c) => c.some(Boolean))
        .map(([id = '', name = '', team = '', role = 'dealer', sheet = '']) => {
          const t = view.teams.find((x) => x.name.toLowerCase() === team.toLowerCase())
          const r = (Object.keys(ROLE_NAMES) as Role[]).find((k) => k === role.toLowerCase() || ROLE_NAMES[k].toLowerCase() === role.toLowerCase()) ?? null
          let problem = !id || !name ? 'ID and name are needed' : team && !t ? `No team called ${team}` : !r ? `Unknown role ${role}` : ''
          if (!problem && sheet) {
            try {
              sheetIdFrom(sheet)
            } catch {
              problem = 'Sheet link is not valid'
            }
          }
          return { id: id.toUpperCase(), name, teamId: t?.id ?? null, role: r ?? 'dealer', sheet, problem }
        }),
    [text, view.teams],
  )
  if (done)
    return (
      <Modal title="Import finished" onClose={onClose} wide>
        <p>Give each person their temporary password in person. They choose their own when they first sign in. This list is shown only once.</p>
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="left">ID</th>
                <th className="left">Name</th>
                <th className="left">Temporary password</th>
              </tr>
            </thead>
            <tbody>
              {done.map((d) => (
                <tr key={d.id}>
                  <td className="left">{d.id}</td>
                  <td className="left">{d.name}</td>
                  <td className="left">{d.password ? <code>{d.password}</code> : <span className="bad-text">{d.error}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="modal-actions">
          <Button kind="secondary" icon="copy" onClick={async () => setCopied(await copyText(done.filter((d) => d.password).map((d) => `${d.id}\t${d.name}\t${d.password}`).join('\n')))}>
            {copied ? 'Copied' : 'Copy all'}
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Modal>
    )
  const ready = rows.filter((r) => !r.problem)
  return (
    <Modal title="Import people" onClose={onClose} wide>
      <p className="muted">One person per line: ID, name, team, role, sheet link. Copy the columns straight from a spreadsheet. Role and sheet link are optional; role defaults to dealer.</p>
      <Field label="People">
        {(id) => <textarea id={id} rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={'GP-27, Dana Example, Team A, dealer, https://docs.google.com/spreadsheets/d/…\nTM-05, Sam Example, Team B, team manager'} spellCheck={false} />}
      </Field>
      {rows.length > 0 && (
        <ul className="import-preview">
          {rows.map((r, i) => (
            <li key={i} className={r.problem ? 'bad' : 'good'}>
              <Icon name={r.problem ? 'alert' : 'check'} size={15} />
              <span>
                {r.id || '?'} {r.name}
              </span>
              <small>{r.problem || `${ROLE_NAMES[r.role]}${r.teamId ? `, ${view.teams.find((t) => t.id === r.teamId)!.name}` : ''}${r.sheet ? ', sheet linked' : ''}`}</small>
            </li>
          ))}
        </ul>
      )}
      <div className="modal-actions">
        <Button kind="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!ready.length}
          busy={busy}
          onClick={async () => {
            setBusy(true)
            const out = []
            for (const r of ready) {
              const res = await act({ type: 'person.create', person: { id: r.id, name: r.name, role: r.role, teamId: r.role === 'om' ? null : r.teamId, sheetId: r.sheet || null } })
              out.push({ id: r.id, name: r.name, ...res })
            }
            setBusy(false)
            setDone(out)
          }}
        >
          Import {ready.length} {ready.length === 1 ? 'person' : 'people'}
        </Button>
      </div>
    </Modal>
  )
}

function TeamModal({ view, act, team, onClose }: { view: StaffView; act: Act; team: Team | null; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const [name, setName] = useState(team?.name ?? '')
  const [managerId, setManager] = useState(team?.managerId ?? '')
  const managers = view.people.filter((p) => p.role === 'tm' && p.active)
  return (
    <Modal title={team ? `Edit ${team.name}` : 'Add a team'} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await run({ type: 'team.save', team: { id: team?.id ?? '', name, managerId: managerId || null } }, team ? 'Team saved' : 'Team added')) onClose()
        }}
      >
        <Field label="Team name">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} required />}</Field>
        <Field label="Team manager" hint="They see this team’s overview first.">
          {(id) => (
            <select id={id} value={managerId} onChange={(e) => setManager(e.target.value)}>
              <option value="">No manager yet</option>
              {managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.id})
                </option>
              ))}
            </select>
          )}
        </Field>
        <ErrorLine error={error} />
        <div className="modal-actions">
          <Button type="button" kind="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" busy={busy}>
            {team ? 'Save team' : 'Add team'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function People({ view, act, now }: { view: StaffView; act: Act; now: number }) {
  const [tab, setTab] = useState<'people' | 'teams'>('people')
  const [role, setRole] = useState<'all' | Role>('all')
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<Person | 'new' | null>(null)
  const [editTeam, setEditTeam] = useState<Team | 'new' | null>(null)
  const [importing, setImporting] = useState(false)
  const [removeTeam, setRemoveTeam] = useState<Team | null>(null)
  const { run } = useRun(act)
  const people = view.people
    .filter((p) => (role === 'all' || p.role === role) && `${p.name} ${p.id}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.role.localeCompare(b.role) || a.name.localeCompare(b.name))
  const teamName = (id: string | null) => view.teams.find((t) => t.id === id)?.name ?? '–'
  return (
    <div className="stack-page">
      <div className="toolbar">
        <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'people', label: `People (${view.people.length})` }, { value: 'teams', label: `Teams (${view.teams.length})` }]} />
        <div className="toolbar-actions">
          {tab === 'people' ? (
            <>
              <Button kind="secondary" icon="list" onClick={() => setImporting(true)}>
                Import list
              </Button>
              <Button icon="plus" onClick={() => setEdit('new')}>
                Add person
              </Button>
            </>
          ) : (
            <Button icon="plus" onClick={() => setEditTeam('new')}>
              Add team
            </Button>
          )}
        </div>
      </div>
      {tab === 'people' ? (
        <Card
          title="Everyone with access"
          action={
            <div className="filters">
              <label className="search">
                <Icon name="search" size={16} />
                <span className="sr-only">Find a person</span>
                <input id="people-search" type="search" placeholder="Name or ID" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <select id="people-role" aria-label="Role" value={role} onChange={(e) => setRole(e.target.value as 'all' | Role)}>
                <option value="all">All roles</option>
                {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_NAMES[r]}
                  </option>
                ))}
              </select>
            </div>
          }
        >
          <div className="scroll">
            <table className="data people">
              <thead>
                <tr>
                  <th className="left name">Person</th>
                  <th className="left">Role</th>
                  <th className="left">Team</th>
                  <th className="left">Sheet</th>
                  <th className="left">Status</th>
                  <th className="left">Last sign-in</th>
                  <th>
                    <span className="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => {
                  const acc = view.accounts?.[p.id]
                  return (
                    <tr key={p.id} className={p.active ? '' : 'inactive'}>
                      <th scope="row" className="left name">
                        <span className="person">
                          <Avatar name={p.name} size={32} />
                          <span>
                            <b>{p.name}</b>
                            <small>{p.id}</small>
                          </span>
                        </span>
                      </th>
                      <td className="left">{ROLE_NAMES[p.role]}</td>
                      <td className="left">{p.role === 'om' ? '–' : teamName(p.teamId)}</td>
                      <td className="left">{p.role !== 'dealer' ? '–' : p.sheetId ? <Pill tone="good" icon="check">Linked</Pill> : <Pill tone="warn">Not linked</Pill>}</td>
                      <td className="left">{!p.active ? <Pill>Turned off</Pill> : acc?.mustChange ? <Pill tone="brass">Awaiting first sign-in</Pill> : <Pill tone="good">Active</Pill>}</td>
                      <td className="left muted">{acc?.lastLogin ? ago(acc.lastLogin, now) : 'Never'}</td>
                      <td>
                        <button className="icon-btn" onClick={() => setEdit(p)} aria-label={`Edit ${p.name}`}>
                          <Icon name="edit" size={17} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!people.length && <Empty icon="search" title="Nobody matches" />}
          </div>
        </Card>
      ) : (
        <div className="team-grid">
          {view.teams.map((t) => {
            const members = view.people.filter((p) => p.teamId === t.id && p.role === 'dealer' && p.active)
            const manager = view.people.find((p) => p.id === t.managerId)
            return (
              <Card key={t.id} title={t.name} action={
                <div className="row-actions">
                  <button className="icon-btn" onClick={() => setEditTeam(t)} aria-label={`Edit ${t.name}`}>
                    <Icon name="edit" size={17} />
                  </button>
                  <button className="icon-btn" onClick={() => setRemoveTeam(t)} aria-label={`Delete ${t.name}`}>
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              }>
                <p className="team-manager">
                  <Icon name="user" size={16} />
                  {manager ? manager.name : 'No manager yet'}
                </p>
                <p className="team-count">
                  <b>{members.length}</b> dealers
                </p>
                <div className="avatar-row" aria-hidden="true">
                  {members.slice(0, 8).map((m) => (
                    <Avatar key={m.id} name={m.name} size={28} />
                  ))}
                  {members.length > 8 && <span className="more">+{members.length - 8}</span>}
                </div>
              </Card>
            )
          })}
          {!view.teams.length && <Empty icon="users" title="No teams yet">Add a team, then give it a manager and dealers.</Empty>}
        </div>
      )}
      {edit && <PersonModal view={view} act={act} person={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {editTeam && <TeamModal view={view} act={act} team={editTeam === 'new' ? null : editTeam} onClose={() => setEditTeam(null)} />}
      {importing && <ImportModal view={view} act={act} onClose={() => setImporting(false)} />}
      {removeTeam && (
        <Confirm title={`Delete ${removeTeam.name}?`} text="Only empty teams can be deleted. Move its dealers first." action="Delete team" danger onYes={() => run({ type: 'team.delete', id: removeTeam.id }, 'Team deleted')} onClose={() => setRemoveTeam(null)} />
      )}
    </div>
  )
}

// Lucky points

const REASONS = ['Extra shift', 'Covered a break at short notice', 'Took an emergency table', 'Stayed late to cover a table', 'Swapped shifts to help the schedule']

export function LuckyAdmin({ view, act, month }: { view: StaffView; act: Act; month: string }) {
  const { run, busy, error } = useRun(act)
  const dealers = view.people.filter((p) => p.role === 'dealer' && p.active).sort((a, b) => a.name.localeCompare(b.name))
  const today = new Date().toLocaleDateString('en-CA')
  const [form, setForm] = useState({ dealerId: '', points: '24', reason: REASONS[0]!, other: '', date: today })
  const [source, setSource] = useState<'all' | 'sheet' | 'portal'>('all')
  const [remove, setRemove] = useState<string | null>(null)
  const nameOf = (id: string) => view.people.find((p) => p.id === id)?.name ?? id
  const entries = view.profiles
    .flatMap((p) => p.lucky)
    .filter((e) => e.date.startsWith(month) && (source === 'all' || e.source === source))
    .sort((a, b) => b.date.localeCompare(a.date))
  const leaders = view.profiles
    .map((p) => ({ p, s: luckyFor(p.lucky, month, view.settings.luckyPerMistake) }))
    .filter((x) => x.s.points > 0)
    .sort((a, b) => b.s.points - a.s.points)
    .slice(0, 6)
  return (
    <div className="page-grid">
      <Card title="Give lucky points" className="wide">
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault()
            const reason = form.reason === 'Other' ? form.other : form.reason
            const ok = await run({ type: 'lucky.add', dealerId: form.dealerId, points: Number(form.points), reason, date: form.date }, `${form.points} lucky points added for ${nameOf(form.dealerId)}`)
            if (ok) setForm((f) => ({ ...f, dealerId: '', other: '' }))
          }}
        >
          <Field label="Dealer">
            {(id) => (
              <select id={id} value={form.dealerId} onChange={(e) => setForm({ ...form, dealerId: e.target.value })} required>
                <option value="">Choose a dealer</option>
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.id})
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Points" hint={`${view.settings.luckyPerMistake} points clear one mistake. Use a minus number to correct.`}>
            {(id) => <input id={id} type="number" inputMode="numeric" min={-240} max={240} step={1} value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required />}
          </Field>
          <Field label="Reason">
            {(id) => (
              <select id={id} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
                {[...REASONS, 'Other'].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Date">{(id) => <input id={id} type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />}</Field>
          {form.reason === 'Other' && (
            <div className="full">
              <Field label="Describe the reason">{(id) => <input id={id} value={form.other} onChange={(e) => setForm({ ...form, other: e.target.value })} required maxLength={80} />}</Field>
            </div>
          )}
          <div className="full">
            <ErrorLine error={error} />
          </div>
          <div className="full form-actions">
            <p className="muted small">Pit bosses and Scheduling can also add points in the Lucky points tab of the sync sheet.</p>
            <Button type="submit" icon="clover" busy={busy}>
              Add points
            </Button>
          </div>
        </form>
      </Card>
      <Card title={`Most points in ${monthName(month)}`} className="side">
        {leaders.length ? (
          <ol className="leaders">
            {leaders.map(({ p, s }) => (
              <li key={p.person.id}>
                <Avatar name={p.person.name} size={30} />
                <span>{p.person.name}</span>
                <b>{s.points}</b>
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">No lucky points yet this month.</p>
        )}
      </Card>
      <Card
        title={`All entries for ${monthName(month)}`}
        className="span-all"
        action={<Segmented label="Source" value={source} onChange={setSource} options={[{ value: 'all', label: 'All' }, { value: 'sheet', label: 'From sheet' }, { value: 'portal', label: 'From portal' }]} />}
      >
        {entries.length ? (
          <div className="scroll">
            <table className="data">
              <thead>
                <tr>
                  <th className="left">Date</th>
                  <th className="left name">Dealer</th>
                  <th>Points</th>
                  <th className="left">Reason</th>
                  <th className="left">Added by</th>
                  <th className="left">Source</th>
                  <th>
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="left">{dateText(e.date)}</td>
                    <th scope="row" className="left name">
                      {nameOf(e.dealerId)}
                    </th>
                    <td className={e.points < 0 ? 'off' : ''}>
                      <b>
                        {e.points > 0 ? '+' : ''}
                        {e.points}
                      </b>
                    </td>
                    <td className="left">{e.reason}</td>
                    <td className="left">{e.by}</td>
                    <td className="left">{e.source === 'sheet' ? <Pill>Sheet</Pill> : <Pill tone="brass">Portal</Pill>}</td>
                    <td>
                      {e.source === 'portal' && (
                        <button className="icon-btn" onClick={() => setRemove(e.id)} aria-label="Remove entry">
                          <Icon name="trash" size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty icon="clover" title="No entries for this month" />
        )}
      </Card>
      {remove && <Confirm title="Remove these points?" text="The dealer’s total for the month goes down straight away." action="Remove" danger onYes={() => run({ type: 'lucky.remove', id: remove }, 'Entry removed')} onClose={() => setRemove(null)} />}
    </div>
  )
}

// Notices

export function NoticesPage({ view, act, now }: { view: View; act: Act; now: number }) {
  const { run, busy, error } = useRun(act)
  const om = view.me.role === 'om'
  const canPost = om || (view.me.role === 'tm' && view.me.teamId)
  const [form, setForm] = useState({ title: '', body: '', audience: om ? 'all' : (view.me.teamId ?? ''), pinned: false })
  const [remove, setRemove] = useState<string | null>(null)
  return (
    <div className="page-grid">
      <Card title="Notice board" className={canPost ? 'wide' : 'span-all'}>
        <Notices notices={view.announcements} now={now} teams={view.teams} onDelete={setRemove} canDelete={(n) => om || n.byId === view.me.id} />
      </Card>
      {canPost && (
        <Card title="Post a notice" className="side">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              if (await run({ type: 'notice.create', ...form }, 'Notice posted')) setForm((f) => ({ ...f, title: '', body: '', pinned: false }))
            }}
          >
            <Field label="Title">{(id) => <input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={90} />}</Field>
            <Field label="Message">{(id) => <textarea id={id} rows={5} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required maxLength={1200} />}</Field>
            <Field label="Who sees it">
              {(id) => (
                <select id={id} value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} disabled={!om}>
                  {om && <option value="all">Everyone</option>}
                  {view.teams
                    .filter((t) => om || t.id === view.me.teamId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} only
                      </option>
                    ))}
                </select>
              )}
            </Field>
            {om && (
              <label className="check">
                <input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />
                <span>Pin to the top</span>
              </label>
            )}
            <ErrorLine error={error} />
            <Button type="submit" icon="megaphone" busy={busy}>
              Post notice
            </Button>
          </form>
        </Card>
      )}
      {remove && <Confirm title="Remove this notice?" text="It disappears for everyone straight away." action="Remove" danger onYes={() => run({ type: 'notice.delete', id: remove }, 'Notice removed')} onClose={() => setRemove(null)} />}
    </div>
  )
}

// Rules and targets

export function Rules({ view, act }: { view: StaffView; act: Act }) {
  const { run, busy, error } = useRun(act)
  const s = view.settings
  const [form, setForm] = useState({ bjPod: String(s.targets.bjPod.value), baPod: String(s.targets.baPod.value), wheel: String(Math.round(s.targets.wheel.value * 1000) / 10), per: String(s.luckyPerMistake) })
  const settings = (): Settings => ({
    targets: {
      bjPod: { ...s.targets.bjPod, value: Number(form.bjPod) },
      baPod: { ...s.targets.baPod, value: Number(form.baPod) },
      wheel: { ...s.targets.wheel, value: Math.round(Number(form.wheel) * 10) / 1000 },
    },
    luckyPerMistake: Number(form.per),
  })
  return (
    <div className="page-grid">
      <Card title="Targets and lucky points" className="wide">
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault()
            await run({ type: 'settings.update', settings: settings() }, 'Saved. Everyone sees the new rules now.')
          }}
        >
          <Field label="Blackjack POD target" hint="A dealer is on target below this.">
            {(id) => <input id={id} type="number" step="0.01" min="0.01" inputMode="decimal" value={form.bjPod} onChange={(e) => setForm({ ...form, bjPod: e.target.value })} required />}
          </Field>
          <Field label="Baccarat POD target" hint="A dealer is on target below this.">
            {(id) => <input id={id} type="number" step="0.1" min="0.1" inputMode="decimal" value={form.baPod} onChange={(e) => setForm({ ...form, baPod: e.target.value })} required />}
          </Field>
          <Field label="Wheel accuracy target, %" hint="A dealer is on target above this.">
            {(id) => <input id={id} type="number" step="0.1" min="0.1" max="99.9" inputMode="decimal" value={form.wheel} onChange={(e) => setForm({ ...form, wheel: e.target.value })} required />}
          </Field>
          <Field label="Lucky points per mistake" hint="This many points clear one mistake.">
            {(id) => <input id={id} type="number" step="1" min="1" max="1000" inputMode="numeric" value={form.per} onChange={(e) => setForm({ ...form, per: e.target.value })} required />}
          </Field>
          <div className="full">
            <ErrorLine error={error} />
          </div>
          <div className="full form-actions">
            <p className="muted small">Changes apply instantly for every signed-in person and are kept in the activity log.</p>
            <Button type="submit" busy={busy}>
              Save rules
            </Button>
          </div>
        </form>
      </Card>
      <Card title="Where numbers come from" className="side">
        <ul className="plain-list">
          <li>The final score, PODs, wheel accuracy, hours and mistakes come from the Results tab of each dealer’s sheet.</li>
          <li>Evaluations come from the monthly tabs, such as December 2026.</li>
          <li>Targets here decide what shows as on or off target. They do not change the final score, which the sheet works out.</li>
        </ul>
      </Card>
    </div>
  )
}

// Sync

export function SyncPage({ view, now }: { view: StaffView; now: number }) {
  const sync = view.sync!
  const dealers = view.people.filter((p) => p.role === 'dealer' && p.active)
  const stale = !sync.lastAt || now - sync.lastAt > 3 * 60_000
  const rows = dealers
    .map((p) => ({ p, s: sync.sheets[p.id] }))
    .sort((a, b) => (b.s?.problems.length ?? 0) - (a.s?.problems.length ?? 0) || Number(!a.p.sheetId) - Number(!b.p.sheetId) || a.p.name.localeCompare(b.p.name))
  const origin = typeof location !== 'undefined' ? location.origin : ''
  return (
    <div className="page-grid">
      <Card title="Status" className="wide">
        <div className={`sync-state big ${stale ? 'bad' : 'good'}`}>
          <Icon name={stale ? 'alert' : 'sync'} size={28} />
          <div>
            <b>{stale ? 'The sync has not run for a while' : 'Syncing every minute'}</b>
            <small>Last run {ago(sync.lastAt, now)}. Each run reads only the sheets that changed.</small>
          </div>
        </div>
        {sync.problems.length > 0 && (
          <ul className="problems">
            {sync.problems.map((p) => (
              <li key={p}>
                <Icon name="alert" size={15} />
                {p}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Set up" className="side">
        <ol className="steps">
          <li>Make one Google Sheet for the sync, owned by an account that can open every dealer sheet.</li>
          <li>Open Extensions, then Apps Script, and paste the script from the project’s google-sheet folder.</li>
          <li>
            In Script Properties add PORTAL_URL <code>{origin || 'https://…'}</code> and SYNC_TOKEN from the server settings.
          </li>
          <li>Run Set up once. It adds the Lucky points tab and the every-minute timer.</li>
        </ol>
      </Card>
      <Card title={`Dealer sheets (${dealers.filter((d) => d.sheetId).length} of ${dealers.length} linked)`} className="span-all">
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="left name">Dealer</th>
                <th className="left">Sheet</th>
                <th className="left">Last read</th>
                <th className="left">Problems</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ p, s }) => (
                <tr key={p.id}>
                  <th scope="row" className="left name">
                    <a className="person" href={`#dealer-${p.id}`}>
                      <span>
                        <b>{p.name}</b>
                        <small>{p.id}</small>
                      </span>
                    </a>
                  </th>
                  <td className="left">
                    {!p.sheetId ? (
                      <Pill tone="warn">Not linked</Pill>
                    ) : view.sample ? (
                      <Pill tone="good" icon="check">Linked</Pill>
                    ) : (
                      <a className="link" href={`https://docs.google.com/spreadsheets/d/${p.sheetId}/edit`} target="_blank" rel="noreferrer noopener">
                        Open sheet <Icon name="external" size={13} />
                      </a>
                    )}
                  </td>
                  <td className="left muted">{s?.at ? ago(s.at, now) : 'Not yet'}</td>
                  <td className="left">
                    {s?.problems.length ? (
                      <ul className="problems inline">
                        {s.problems.map((x) => (
                          <li key={x}>{x}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}

export function Activity({ view, now }: { view: StaffView; now: number }) {
  const [query, setQuery] = useState('')
  const list = (view.audit ?? []).filter((a) => `${a.actor} ${a.text}`.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Card
      title="Activity log"
      action={
        <label className="search">
          <Icon name="search" size={16} />
          <span className="sr-only">Search the log</span>
          <input id="audit-search" type="search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      }
    >
      <p className="muted small">Every change made in the portal, newest first. Kept for the last 2,000 changes.</p>
      {list.length ? (
        <ol className="audit">
          {list.map((a) => (
            <li key={a.id}>
              <Avatar name={a.actor} size={30} />
              <div>
                <p>
                  <b>{a.actor}</b> {a.text.charAt(0).toLowerCase() + a.text.slice(1)}
                </p>
                <time dateTime={new Date(a.at).toISOString()}>{new Date(a.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, {ago(a.at, now)}</time>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty icon="history" title="Nothing logged yet" />
      )}
    </Card>
  )
}

export function Account({ view, portal, theme, setTheme }: { view: View; portal: Portal; theme: ThemePref; setTheme: (t: ThemePref) => void }) {
  return (
    <div className="page-grid">
      <Card title="Your details" className="wide">
        <div className="profile-head">
          <Avatar name={view.me.name} size={64} me />
          <div>
            <h3>{view.me.name}</h3>
            <p className="muted">
              {view.me.id}, {ROLE_NAMES[view.me.role]}
              {view.teamName ? `, ${view.teamName}` : ''}
            </p>
          </div>
        </div>
        <p className="muted small">Your name, ID, role and team are managed by operations managers.</p>
      </Card>
      <Card title="Appearance" className="side">
        <Segmented
          label="Theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: 'Light', icon: 'sun' },
            { value: 'dark', label: 'Dark', icon: 'moon' },
            { value: 'system', label: 'Device', icon: 'monitor' },
          ]}
        />
      </Card>
      <Card title="Change password" className="wide">
        {portal.config.demo ? <p className="muted">Passwords cannot be changed in the demo.</p> : <ChangePassword portal={portal} name={view.me.name} />}
      </Card>
    </div>
  )
}
