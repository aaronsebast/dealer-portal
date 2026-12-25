import { useMemo, useState } from 'react'
import { ROLE_NAMES, sheetIdFrom, type Action } from '../../shared/actions.ts'
import { luckyFor, monthName } from '../../shared/metrics.ts'
import type { Person, Role, Settings, StaffView, Team, View } from '../../shared/types.ts'
import type { Portal } from '../portal.ts'
import type { ThemePref } from '../theme.ts'
import { BrandCard } from './Control.tsx'
import { getLang, LANGS, t, useLang } from '../i18n.ts'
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
      {t(error)}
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
          {t('Cancel')}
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
    <Modal title={t('Temporary password')} onClose={onClose}>
      <p>
        {t('Give this to {name} in person. They sign in with {id} and choose their own password straight away. It is shown only once.', { name, id })}
      </p>
      <div className="secret">
        <code>{password}</code>
        <Button kind="secondary" icon="copy" onClick={async () => setCopied(await copyText(`${id} ${password}`))}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div className="modal-actions">
        <Button onClick={onClose}>{t('Done')}</Button>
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
        <Field label={t('ID')} hint={t('As on their sheet, like GP-27')}>
          {(id) => <input id={id} value={form.id} onChange={(e) => set({ id: e.target.value })} disabled={!!person} required autoCapitalize="characters" spellCheck={false} />}
        </Field>
        <Field label={t('Full name')}>{(id) => <input id={id} value={form.name} onChange={(e) => set({ name: e.target.value })} required />}</Field>
        <Field label={t('Role')}>
          {(id) => (
            <select id={id} value={form.role} onChange={(e) => set({ role: e.target.value as Role })}>
              {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {t(ROLE_NAMES[r])}
                </option>
              ))}
            </select>
          )}
        </Field>
        {form.role !== 'om' && (
          <Field label={t('Team')}>
            {(id) => (
              <select id={id} value={form.teamId} onChange={(e) => set({ teamId: e.target.value })}>
                <option value="">{t('No team')}</option>
                {view.teams.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {form.role === 'dealer' && (
          <div className="full">
            <Field label={t('Google Sheet link')} hint={t('Paste the address of this dealer’s own sheet. The sync reads it every minute.')}>
              {(id) => <input id={id} value={form.sheet} onChange={(e) => set({ sheet: e.target.value })} placeholder={t('https://docs.google.com/spreadsheets/d/…')} inputMode="url" />}
            </Field>
          </div>
        )}
        {person && (
          <label className="check full">
            <input type="checkbox" checked={form.active} onChange={(e) => set({ active: e.target.checked })} />
            <span>
              {t('Account active')}
              <small>{t('Turning it off signs them out and removes them from the ranking.')}</small>
            </span>
          </label>
        )}
        <div className="full">
          <ErrorLine error={error} />
        </div>
        <div className="modal-actions full">
          {person && (
            <Button type="button" kind="ghost" icon="key" onClick={() => setConfirmReset(true)}>
              {t('Reset password')}
            </Button>
          )}
          <Button type="button" kind="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" busy={busy}>
            {person ? 'Save changes' : 'Add person'}
          </Button>
        </div>
      </form>
      {confirmReset && person && (
        <Confirm
          title={t('Reset password?')}
          text={`${person.name} is signed out everywhere and gets a new temporary password.`}
          action={t('Reset password')}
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
          const found = view.teams.find((x) => x.name.toLowerCase() === team.toLowerCase())
          const r = (Object.keys(ROLE_NAMES) as Role[]).find((k) => k === role.toLowerCase() || ROLE_NAMES[k].toLowerCase() === role.toLowerCase()) ?? null
          let problem = !id || !name ? 'ID and name are needed' : team && !found ? `No team called ${team}` : !r ? `Unknown role ${role}` : ''
          if (!problem && sheet) {
            try {
              sheetIdFrom(sheet)
            } catch {
              problem = 'Sheet link is not valid'
            }
          }
          return { id: id.toUpperCase(), name, teamId: found?.id ?? null, role: r ?? 'dealer', sheet, problem }
        }),
    [text, view.teams],
  )
  if (done)
    return (
      <Modal title={t('Import finished')} onClose={onClose} wide>
        <p>{t('Give each person their temporary password in person. They choose their own when they first sign in. This list is shown only once.')}</p>
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="left">{t('ID')}</th>
                <th className="left">{t('Name')}</th>
                <th className="left">{t('Temporary password')}</th>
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
          <Button onClick={onClose}>{t('Done')}</Button>
        </div>
      </Modal>
    )
  const ready = rows.filter((r) => !r.problem)
  return (
    <Modal title={t('Import people')} onClose={onClose} wide>
      <p className="muted">{t('One person per line: ID, name, team, role, sheet link. Copy the columns straight from a spreadsheet. Role and sheet link are optional; role defaults to dealer.')}</p>
      <Field label={t('People')}>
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
              <small>{r.problem || `${ROLE_NAMES[r.role]}${r.teamId ? `, ${view.teams.find((x) => x.id === r.teamId)!.name}` : ''}${r.sheet ? ', sheet linked' : ''}`}</small>
            </li>
          ))}
        </ul>
      )}
      <div className="modal-actions">
        <Button kind="secondary" onClick={onClose}>
          {t('Cancel')}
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
          {t('Import')}{' '}{ready.length} {ready.length === 1 ? 'person' : 'people'}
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
          if (await run({ type: 'team.save', team: { id: team?.id ?? '', name, managerId: managerId || null } }, team ? t('Team saved') : t('Team added'))) onClose()
        }}
      >
        <Field label={t('Team name')}>{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} required />}</Field>
        <Field label={t('Team manager')} hint={t('They see this team’s overview first.')}>
          {(id) => (
            <select id={id} value={managerId} onChange={(e) => setManager(e.target.value)}>
              <option value="">{t('No manager yet')}</option>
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
            {t('Cancel')}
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
  const [removePerson, setRemovePerson] = useState<Person | null>(null)
  const { run } = useRun(act)
  const people = view.people
    .filter((p) => (role === 'all' || p.role === role) && `${p.name} ${p.id}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => Number(b.active) - Number(a.active) || a.role.localeCompare(b.role) || a.name.localeCompare(b.name))
  const teamName = (id: string | null) => view.teams.find((x) => x.id === id)?.name ?? '–'
  return (
    <div className="stack-page">
      <div className="toolbar">
        <Segmented label={t('Show')} value={tab} onChange={setTab} options={[{ value: 'people', label: `${t('People')} (${view.people.length})` }, { value: 'teams', label: `${t('Teams')} (${view.teams.length})` }]} />
        <div className="toolbar-actions">
          {tab === 'people' ? (
            <>
              <Button kind="secondary" icon="list" onClick={() => setImporting(true)}>
                {t('Import list')}
              </Button>
              <Button icon="plus" onClick={() => setEdit('new')}>
                {t('Add person')}
              </Button>
            </>
          ) : (
            <Button icon="plus" onClick={() => setEditTeam('new')}>
              {t('Add team')}
            </Button>
          )}
        </div>
      </div>
      {tab === 'people' ? (
        <Card
          title={t('Everyone with access')}
          action={
            <div className="filters">
              <label className="search">
                <Icon name="search" size={16} />
                <span className="sr-only">{t('Find a person')}</span>
                <input id="people-search" type="search" placeholder={t('Name or ID')} value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
              <select id="people-role" aria-label={t('Role')} value={role} onChange={(e) => setRole(e.target.value as 'all' | Role)}>
                <option value="all">{t('All roles')}</option>
                {(Object.keys(ROLE_NAMES) as Role[]).map((r) => (
                  <option key={r} value={r}>
                    {t(ROLE_NAMES[r])}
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
                  <th className="left name">{t('Person')}</th>
                  <th className="left">{t('Role')}</th>
                  <th className="left">{t('Team')}</th>
                  <th className="left">{t('Sheet')}</th>
                  <th className="left">{t('Status')}</th>
                  <th className="left">{t('Last sign-in')}</th>
                  <th>
                    <span className="sr-only">{t('Edit')}</span>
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
                      <td className="left">{t(ROLE_NAMES[p.role])}</td>
                      <td className="left">{p.role === 'om' ? '–' : teamName(p.teamId)}</td>
                      <td className="left">{p.role !== 'dealer' ? '–' : p.sheetId ? <Pill tone="good" icon="check">{t('Linked')}</Pill> : <Pill tone="warn">{t('Not linked')}</Pill>}</td>
                      <td className="left">{!p.active ? <Pill>{t('Turned off')}</Pill> : acc?.mustChange ? <Pill tone="brass">{t('Awaiting first sign-in')}</Pill> : <Pill tone="good">{t('Active')}</Pill>}</td>
                      <td className="left muted">{acc?.lastLogin ? ago(acc.lastLogin, now) : 'Never'}</td>
                      <td>
                        <span className="row-actions">
                          <button className="icon-btn" onClick={() => setEdit(p)} aria-label={`${t('Edit')} ${p.name}`}>
                            <Icon name="edit" size={17} />
                          </button>
                          {p.id !== view.me.id && (
                            <button className="icon-btn danger" onClick={() => setRemovePerson(p)} aria-label={`${t('Delete')} ${p.name}`}>
                              <Icon name="trash" size={17} />
                            </button>
                          )}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!people.length && <Empty icon="search" title={t('Nobody matches')} />}
          </div>
        </Card>
      ) : (
        <div className="team-grid">
          {view.teams.map((team) => {
            const members = view.people.filter((p) => p.teamId === team.id && p.role === 'dealer' && p.active)
            const manager = view.people.find((p) => p.id === team.managerId)
            return (
              <Card key={team.id} title={team.name} action={
                <div className="row-actions">
                  <button className="icon-btn" onClick={() => setEditTeam(team)} aria-label={`${t('Edit')} ${team.name}`}>
                    <Icon name="edit" size={17} />
                  </button>
                  <button className="icon-btn" onClick={() => setRemoveTeam(team)} aria-label={`${t('Delete')} ${team.name}`}>
                    <Icon name="trash" size={17} />
                  </button>
                </div>
              }>
                <p className="team-manager">
                  <Icon name="user" size={16} />
                  {manager ? manager.name : t('No manager yet')}
                </p>
                <p className="team-count">
                  <b>{members.length}</b>{' '}{t('dealers')}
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
          {!view.teams.length && <Empty icon="users" title={t('No teams yet')}>{t('Add a team, then give it a manager and dealers.')}</Empty>}
        </div>
      )}
      {edit && <PersonModal view={view} act={act} person={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {editTeam && <TeamModal view={view} act={act} team={editTeam === 'new' ? null : editTeam} onClose={() => setEditTeam(null)} />}
      {importing && <ImportModal view={view} act={act} onClose={() => setImporting(false)} />}
      {removePerson && (
        <Confirm
          title={t('Delete {name}?', { name: removePerson.name })}
          text={t('Their sign-in, stats, evaluations and lucky points are removed from the portal. Their Google Sheet is not touched. To keep the history, turn the account off instead.')}
          action={t('Delete for good')}
          danger
          onYes={() => run({ type: 'person.delete', id: removePerson.id }, t('{name} was deleted', { name: removePerson.name }))}
          onClose={() => setRemovePerson(null)}
        />
      )}
      {removeTeam && (
        <Confirm title={t('Delete {name}?', { name: removeTeam.name })} text={t('Only empty teams can be deleted. Move its dealers first.')} action={t('Delete team')} danger onYes={() => run({ type: 'team.delete', id: removeTeam.id }, t('Team deleted'))} onClose={() => setRemoveTeam(null)} />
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
      <Card title={t('Give lucky points')} className="wide">
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault()
            const reason = form.reason === 'Other' ? form.other : form.reason
            const ok = await run({ type: 'lucky.add', dealerId: form.dealerId, points: Number(form.points), reason, date: form.date }, `${form.points} lucky points added for ${nameOf(form.dealerId)}`)
            if (ok) setForm((f) => ({ ...f, dealerId: '', other: '' }))
          }}
        >
          <Field label={t('Dealer')}>
            {(id) => (
              <select id={id} value={form.dealerId} onChange={(e) => setForm({ ...form, dealerId: e.target.value })} required>
                <option value="">{t('Choose a dealer')}</option>
                {dealers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.id})
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('Points')} hint={`${view.settings.luckyPerMistake} points clear one mistake. Use a minus number to correct.`}>
            {(id) => <input id={id} type="number" inputMode="numeric" min={-240} max={240} step={1} value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required />}
          </Field>
          <Field label={t('Reason')}>
            {(id) => (
              <select id={id} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
                {[...REASONS, 'Other'].map((r) => (
                  <option key={r} value={r}>
                    {t(r)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('Date')}>{(id) => <input id={id} type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />}</Field>
          {form.reason === 'Other' && (
            <div className="full">
              <Field label={t('Describe the reason')}>{(id) => <input id={id} value={form.other} onChange={(e) => setForm({ ...form, other: e.target.value })} required maxLength={80} />}</Field>
            </div>
          )}
          <div className="full">
            <ErrorLine error={error} />
          </div>
          <div className="full form-actions">
            <p className="muted small">{t('Pit bosses and Scheduling can also add points in the Lucky points tab of the sync sheet.')}</p>
            <Button type="submit" icon="clover" busy={busy}>
              {t('Add points')}
            </Button>
          </div>
        </form>
      </Card>
      <Card title={t('Most points in {month}', { month: monthName(month, false, getLang()) })} className="side">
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
          <p className="muted">{t('No lucky points yet this month.')}</p>
        )}
      </Card>
      <Card
        title={t('All entries for {month}', { month: monthName(month, false, getLang()) })}
        className="span-all"
        action={<Segmented label={t('Source')} value={source} onChange={setSource} options={[{ value: 'all', label: t('All') }, { value: 'sheet', label: t('From sheet') }, { value: 'portal', label: t('From portal') }]} />}
      >
        {entries.length ? (
          <div className="scroll">
            <table className="data">
              <thead>
                <tr>
                  <th className="left">{t('Date')}</th>
                  <th className="left name">{t('Dealer')}</th>
                  <th>{t('Points')}</th>
                  <th className="left">{t('Reason')}</th>
                  <th className="left">{t('Added by')}</th>
                  <th className="left">{t('Source')}</th>
                  <th>
                    <span className="sr-only">{t('Remove')}</span>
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
                    <td className="left">{e.source === 'sheet' ? <Pill>{t('Sheet')}</Pill> : <Pill tone="brass">{t('Portal')}</Pill>}</td>
                    <td>
                      {e.source === 'portal' && (
                        <button className="icon-btn" onClick={() => setRemove(e.id)} aria-label={t('Remove entry')}>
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
          <Empty icon="clover" title={t('No entries for this month')} />
        )}
      </Card>
      {remove && <Confirm title={t('Remove these points?')} text={t('The dealer’s total for the month goes down straight away.')} action={t('Remove')} danger onYes={() => run({ type: 'lucky.remove', id: remove }, t('Entry removed'))} onClose={() => setRemove(null)} />}
    </div>
  )
}

// Notices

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
      <Card title={t('Targets and lucky points')} className="wide">
        <form
          className="form-grid"
          onSubmit={async (e) => {
            e.preventDefault()
            await run({ type: 'settings.update', settings: settings() }, t('Saved. Everyone sees the new rules now.'))
          }}
        >
          <Field label={t('Blackjack POD target')} hint={t('A dealer is on target below this.')}>
            {(id) => <input id={id} type="number" step="0.01" min="0.01" inputMode="decimal" value={form.bjPod} onChange={(e) => setForm({ ...form, bjPod: e.target.value })} required />}
          </Field>
          <Field label={t('Baccarat POD target')} hint={t('A dealer is on target below this.')}>
            {(id) => <input id={id} type="number" step="0.1" min="0.1" inputMode="decimal" value={form.baPod} onChange={(e) => setForm({ ...form, baPod: e.target.value })} required />}
          </Field>
          <Field label={t('Wheel accuracy target, %')} hint={t('A dealer is on target above this.')}>
            {(id) => <input id={id} type="number" step="0.1" min="0.1" max="99.9" inputMode="decimal" value={form.wheel} onChange={(e) => setForm({ ...form, wheel: e.target.value })} required />}
          </Field>
          <Field label={t('Lucky points per mistake')} hint={t('This many points clear one mistake.')}>
            {(id) => <input id={id} type="number" step="1" min="1" max="1000" inputMode="numeric" value={form.per} onChange={(e) => setForm({ ...form, per: e.target.value })} required />}
          </Field>
          <div className="full">
            <ErrorLine error={error} />
          </div>
          <div className="full form-actions">
            <p className="muted small">{t('Changes apply instantly for every signed-in person and are kept in the activity log.')}</p>
            <Button type="submit" busy={busy}>
              {t('Save rules')}
            </Button>
          </div>
        </form>
      </Card>
      <div className="side stack-side">
      <BrandCard view={view} act={act} name={t('Company logo')} />
      <Card title={t('Where numbers come from')}>
        <ul className="plain-list">
          <li>{t('The final score, PODs, wheel accuracy, hours and mistakes come from the Results tab of each dealer’s sheet.')}</li>
          <li>{t('Evaluations come from the monthly tabs, such as December 2026.')}</li>
          <li>{t('Targets here decide what shows as on or off target. They do not change the final score, which the sheet works out.')}</li>
        </ul>
      </Card>
      </div>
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
      <Card title={t('Status')} className="wide">
        <div className={`sync-state big ${stale ? 'bad' : 'good'}`}>
          <Icon name={stale ? 'alert' : 'sync'} size={28} />
          <div>
            <b>{stale ? 'The sync has not run for a while' : 'Syncing every minute'}</b>
            <small>{t('Last run {ago}. Each run reads only the sheets that changed.', { ago: ago(sync.lastAt, now) })}</small>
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
      <Card title={t('Set up')} className="side">
        <ol className="steps">
          <li>{t('Make one Google Sheet for the sync, owned by an account that can open every dealer sheet.')}</li>
          <li>{t('Open Extensions, then Apps Script, and paste the script from the project’s google-sheet folder.')}</li>
          <li>
            {t('In Script Properties add PORTAL_URL and SYNC_TOKEN from the server settings.')} <code>{origin || 'https://…'}</code>
          </li>
          <li>{t('Run Set up once. It adds the Lucky points tab and the every-minute timer.')}</li>
        </ol>
      </Card>
      <Card title={t('Dealer sheets ({a} of {b} linked)', { a: dealers.filter((d) => d.sheetId).length, b: dealers.length })} className="span-all">
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="left name">{t('Dealer')}</th>
                <th className="left">{t('Sheet')}</th>
                <th className="left">{t('Last read')}</th>
                <th className="left">{t('Problems')}</th>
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
                      <Pill tone="warn">{t('Not linked')}</Pill>
                    ) : view.sample ? (
                      <Pill tone="good" icon="check">{t('Linked')}</Pill>
                    ) : (
                      <a className="link" href={`https://docs.google.com/spreadsheets/d/${p.sheetId}/edit`} target="_blank" rel="noreferrer noopener">
                        {t('Open sheet')}{' '}<Icon name="external" size={13} />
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
                      <span className="muted">{t('None')}</span>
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
      title={t('Activity log')}
      action={
        <label className="search">
          <Icon name="search" size={16} />
          <span className="sr-only">{t('Search the log')}</span>
          <input id="audit-search" type="search" placeholder={t('Search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      }
    >
      <p className="muted small">{t('Every change made in the portal, newest first. Kept for the last 2,000 changes.')}</p>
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
        <Empty icon="history" title={t('Nothing logged yet')} />
      )}
    </Card>
  )
}

export function Account({ view, portal, theme, setTheme }: { view: View; portal: Portal; theme: ThemePref; setTheme: (t: ThemePref) => void }) {
  const [lang, setLang] = useLang()
  return (
    <div className="page-grid">
      <Card title={t('Your details')} className="wide">
        <div className="profile-head">
          <Avatar name={view.me.name} size={64} me />
          <div>
            <h3>{view.me.name}</h3>
            <p className="muted">
              {view.me.id}, {t(ROLE_NAMES[view.me.role])}
              {view.teamName ? `, ${view.teamName}` : ''}
            </p>
          </div>
        </div>
        <p className="muted small">{t('Your name, ID, role and team are managed by operations managers.')}</p>
      </Card>
      <Card title={t('Appearance')} className="side">
        <Segmented
          label={t('Theme')}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'light', label: t('Light'), icon: 'sun' },
            { value: 'dark', label: t('Dark'), icon: 'moon' },
            { value: 'system', label: t('Device'), icon: 'monitor' },
          ]}
        />
        <h3 className="card-sub">{t('Language')}</h3>
        <Segmented label={t('Language')} value={lang} onChange={setLang} options={LANGS.map((l) => ({ value: l.id, label: l.name }))} />
      </Card>
      <Card title={t('Change password')} className="wide">
        {portal.config.demo ? <p className="muted">{t('Passwords cannot be changed in the demo.')}</p> : <ChangePassword portal={portal} name={view.me.name} />}
      </Card>
    </div>
  )
}
