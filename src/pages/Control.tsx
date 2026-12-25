import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import type { Action } from '../../shared/actions.ts'
import { AGENT_IDS, AGENT_INFO } from '../../shared/agents.ts'
import { luckyFor, show } from '../../shared/metrics.ts'
import type { AgentId, Alert, MonthKey, Profile, ResultKey, StaffView, View } from '../../shared/types.ts'
import { ago, plural, dateText, month as monthText, STAT, STAT_SHORT, t, timeText } from '../i18n.ts'
import { LogoPlate } from '../ui/Brand.tsx'
import { Notices } from '../ui/blocks.tsx'
import { Icon, type IconName } from '../ui/icons.tsx'
import { Button, Card, Empty, Field, Modal, Pill, Segmented, useToast } from '../ui/kit.tsx'

type Act = (a: Action) => Promise<{ error?: string; password?: string }>

export function useRun(act: Act) {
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
  return { run, busy, error }
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p className="form-error" role="alert">
      <Icon name="alert" size={16} />
      {t(error)}
    </p>
  ) : null
}

/* ── Notices ────────────────────────────────────────────── */

type Audience = 'all' | 'team' | 'people'

export function NoticesPage({ view, act, now }: { view: View; act: Act; now: number }) {
  const { run, busy, error } = useRun(act)
  const om = view.me.role === 'om'
  const staff = view.role !== 'dealer'
  const canPost = om || (view.me.role === 'tm' && !!view.me.teamId)
  const people = staff ? (view as StaffView).people : []
  const [form, setForm] = useState({ title: '', body: '', urgent: false, pinned: false, audience: (om ? 'all' : 'team') as Audience, team: om ? (view.teams[0]?.id ?? '') : (view.me.teamId ?? ''), picked: [] as string[] })
  const [find, setFind] = useState('')
  const [remove, setRemove] = useState<string | null>(null)
  const choosable = people.filter((p) => p.active && p.id !== view.me.id && (om || (p.teamId === view.me.teamId && p.role === 'dealer')))
  const shown = choosable.filter((p) => `${p.name} ${p.id}`.toLowerCase().includes(find.trim().toLowerCase()))
  const toggle = (id: string) => setForm((f) => ({ ...f, picked: f.picked.includes(id) ? f.picked.filter((x) => x !== id) : [...f.picked, id] }))
  const read = (id: string) => act({ type: 'notice.read', id })
  return (
    <div className="page-grid">
      <Card title={t('Notice board')} className={canPost ? 'col-main' : 'span-all'}>
        <Notices
          notices={view.announcements}
          now={now}
          teams={view.teams}
          meId={view.role === 'dealer' ? view.me.id : undefined}
          onRead={view.role === 'dealer' ? read : undefined}
          people={staff ? people : undefined}
          onDelete={setRemove}
          canDelete={(n) => om || n.byId === view.me.id}
        />
      </Card>
      {canPost && (
        <Card title={t('Send a notice')} className="col-side compose">
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const audience = form.audience === 'all' ? 'all' : form.audience === 'team' ? form.team : 'people'
              const ok = await run({ type: 'notice.create', title: form.title, body: form.body, audience, people: form.picked, priority: form.urgent ? 'urgent' : 'normal', pinned: form.pinned }, t('Notice sent'))
              if (ok) setForm((f) => ({ ...f, title: '', body: '', urgent: false, pinned: false, picked: [] }))
            }}
          >
            <div className="priority" role="radiogroup" aria-label={t('How important')}>
              <button type="button" role="radio" aria-checked={!form.urgent} className={!form.urgent ? 'on' : ''} onClick={() => setForm({ ...form, urgent: false })}>
                <Icon name="megaphone" size={17} />
                <span>
                  <b>{t('Normal')}</b>
                  <small>{t('Shows on the notice board')}</small>
                </span>
              </button>
              <button type="button" role="radio" aria-checked={form.urgent} className={form.urgent ? 'on urgent-opt' : 'urgent-opt'} onClick={() => setForm({ ...form, urgent: true })}>
                <Icon name="alert" size={17} />
                <span>
                  <b>{t('Urgent')}</b>
                  <small>{t('Red bar on their home page until read')}</small>
                </span>
              </button>
            </div>
            <Field label={t('Title')}>{(id) => <input id={id} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required maxLength={90} />}</Field>
            <Field label={t('Message')}>{(id) => <textarea id={id} rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required maxLength={1200} />}</Field>
            <div className="field">
              <span className="field-label">{t('Send to')}</span>
              <Segmented
                label={t('Send to')}
                value={form.audience}
                onChange={(audience) => setForm({ ...form, audience })}
                options={[...(om ? [{ value: 'all' as Audience, label: t('Everyone') }] : []), { value: 'team' as Audience, label: om ? t('A team') : t('My team') }, { value: 'people' as Audience, label: t('Selected people') }]}
              />
            </div>
            {form.audience === 'team' && om && (
              <Field label={t('Team')}>
                {(id) => (
                  <select id={id} value={form.team} onChange={(e) => setForm({ ...form, team: e.target.value })}>
                    {view.teams.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
            {form.audience === 'people' && (
              <div className="picker">
                <label className="search">
                  <Icon name="search" size={16} />
                  <span className="sr-only">{t('Find a person')}</span>
                  <input type="search" placeholder={t('Name or ID')} value={find} onChange={(e) => setFind(e.target.value)} />
                </label>
                <p className="picker-count">{t('{n} selected', { n: form.picked.length })}</p>
                <ul>
                  {shown.map((p) => (
                    <li key={p.id}>
                      <label className="check">
                        <input type="checkbox" checked={form.picked.includes(p.id)} onChange={() => toggle(p.id)} />
                        <span>
                          {p.name} <small className="muted">{p.id}</small>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {om && (
              <label className="check">
                <input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />
                <span>{t('Pin to the top')}</span>
              </label>
            )}
            <ErrorLine error={error} />
            <Button type="submit" icon="send" busy={busy} kind={form.urgent ? 'danger' : 'primary'}>
              {form.urgent ? t('Send urgent notice') : t('Send notice')}
            </Button>
          </form>
        </Card>
      )}
      {remove && (
        <Modal title={t('Remove this notice?')} onClose={() => setRemove(null)}>
          <p>{t('It disappears for everyone straight away.')}</p>
          <div className="modal-actions">
            <Button kind="secondary" onClick={() => setRemove(null)}>
              {t('Cancel')}
            </Button>
            <Button
              kind="danger"
              onClick={async () => {
                await run({ type: 'notice.delete', id: remove }, t('Notice removed'))
                setRemove(null)
              }}
            >
              {t('Remove')}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  )
}

/* ── Agents ─────────────────────────────────────────────── */

const AGENT_ICON: Record<AgentId, IconName> = { bjPod: 'cards', baPod: 'cards', wheel: 'wheel', lucky: 'clover', finalScore: 'score', evaluation: 'clipboard', lsk: 'agent' }
const STATE: Record<string, { tone: 'good' | 'warn' | 'bad' | 'neutral'; label: () => string }> = {
  ok: { tone: 'good', label: () => t('Working') },
  warn: { tone: 'warn', label: () => t('Needs a look') },
  error: { tone: 'bad', label: () => t('Problem') },
  idle: { tone: 'neutral', label: () => t('Waiting') },
}

function AlertItem({ a, now, onResolve }: { a: Alert; now: number; onResolve?: () => void }) {
  return (
    <motion.li layout initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 20 }} className={`alert-item ${a.severity}${a.resolved ? ' resolved' : ''}`}>
      <span className="alert-dot" aria-hidden="true" />
      <div>
        <p>{a.text}</p>
        <small>
          {t(AGENT_INFO[a.agent].name)}, {ago(a.at, now)}
          {a.count > 1 ? `, ${t('seen {n} times since {time}', { n: a.count, time: timeText(a.first) })}` : ''}
        </small>
      </div>
      {onResolve && (
        <button className="link" onClick={onResolve}>
          {t('Mark as fixed')}
        </button>
      )}
    </motion.li>
  )
}

export function AgentsPage({ view, act, now }: { view: StaffView; act: Act; now: number }) {
  const { run, busy } = useRun(act)
  const [showOld, setShowOld] = useState(false)
  const agents = view.agents!
  const alerts = view.alerts ?? []
  const open = alerts.filter((a) => !a.resolved)
  const closed = alerts.filter((a) => a.resolved).slice(0, 20)
  const lsk = agents.lsk
  const workers = AGENT_IDS.filter((id) => id !== 'lsk')
  return (
    <div className="stack-page agents-page">
      <section className={`lsk-hero ${open.length ? (open.some((a) => a.severity === 'error') ? 'bad' : 'warn') : 'good'}`}>
        <span className="lsk-orb" aria-hidden="true">
          <motion.span className="lsk-ring" animate={{ rotate: 360 }} transition={{ duration: 12, repeat: Infinity, ease: 'linear' }} />
          <Icon name="agent" size={30} />
        </span>
        <div>
          <p className="hero-label">{t('LSK supervisor')}</p>
          <h2>{open.length ? plural(open.length, { en: ['{n} open message', '{n} open messages'], lv: ['{n} atvērts ziņojums', '{n} atvērti ziņojumi'], ru: ['{n} открытое сообщение', '{n} открытых сообщения', '{n} открытых сообщений'] }) : t('Everything checks out')}</h2>
          <p>{t('Each agent reads one thing from the sheets on every sync. LSK reads the sheets a second way, compares, watches for delays and keeps the ranking right.')}</p>
          <small>
            {t('Last check {ago}', { ago: ago(lsk.lastRun, now) })}
            {lsk.note ? `. ${lsk.note}` : ''}
          </small>
        </div>
        <Button icon="sync" busy={busy} onClick={() => run({ type: 'lsk.run' }, t('LSK checked everything again'))}>
          {t('Run checks now')}
        </Button>
      </section>
      <div className="agent-grid">
        {workers.map((id, i) => {
          const a = agents[id]
          const st = STATE[a.state] ?? STATE.idle!
          return (
            <motion.article key={id} className={`agent ${st.tone}`} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <header>
                <span className="agent-icon">
                  <Icon name={AGENT_ICON[id]} size={18} />
                  {a.state === 'ok' && <span className="agent-live" aria-hidden="true" />}
                </span>
                <div>
                  <h3>{t(AGENT_INFO[id].name)}</h3>
                  <p>{t(AGENT_INFO[id].duty)}</p>
                </div>
              </header>
              <dl>
                <div>
                  <dt>{t('Checked')}</dt>
                  <dd>{a.checked}</dd>
                </div>
                <div>
                  <dt>{t('Changed')}</dt>
                  <dd>{a.changed}</dd>
                </div>
                <div>
                  <dt>{t('Problems')}</dt>
                  <dd className={a.issues ? 'bad-text' : ''}>{a.issues}</dd>
                </div>
              </dl>
              <footer>
                <Pill tone={st.tone}>{st.label()}</Pill>
                <small>{ago(a.lastRun, now)}</small>
              </footer>
            </motion.article>
          )
        })}
      </div>
      <Card
        title={t('Messages from LSK')}
        action={
          open.length > 1 ? (
            <button className="link" onClick={() => run({ type: 'alert.resolve', id: 'all' }, t('All messages closed'))}>
              {t('Close all')}
            </button>
          ) : undefined
        }
      >
        {open.length ? (
          <ul className="alerts">
            <AnimatePresence initial={false}>
              {open.map((a) => (
                <AlertItem key={a.id} a={a} now={now} onResolve={() => run({ type: 'alert.resolve', id: a.id }, t('Message closed'))} />
              ))}
            </AnimatePresence>
          </ul>
        ) : (
          <Empty icon="check" title={t('No open messages')}>{t('When an agent finds a problem, LSK posts it here. Fixed problems close by themselves.')}</Empty>
        )}
        {closed.length > 0 && (
          <>
            <button className="link older" onClick={() => setShowOld(!showOld)} aria-expanded={showOld}>
              {showOld ? t('Hide closed messages') : t('Show closed messages ({n})', { n: closed.length })}
            </button>
            {showOld && (
              <ul className="alerts">
                {closed.map((a) => (
                  <AlertItem key={a.id} a={a} now={now} />
                ))}
              </ul>
            )}
          </>
        )}
      </Card>
    </div>
  )
}

/* ── Reports ────────────────────────────────────────────── */

const REPORT_KEYS: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'totalMistakes', 'evaluation', 'hours']

/** Monday of the week a day belongs to, as YYYY-MM-DD. */
function weekOf(day: string) {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

function csv(rows: (string | number | null)[][]) {
  return rows.map((r) => r.map((v) => (typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : v)).map((c) => (c === null ? '' : /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(',')).join('\n')
}

interface Host {
  use?: (name: 'downloads') => Promise<{ save: (file: { filename: string; data: string }) => Promise<unknown> } | null>
}

async function download(name: string, text: string) {
  // Inside Claude's preview a page may only save files through the viewer.
  const host = (window as { claude?: Host }).claude
  const viewer = host?.use ? await host.use('downloads').catch(() => null) : null
  if (viewer) return void viewer.save({ filename: name, data: `\uFEFF${text}` }).catch(() => {})
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

interface ReportRow {
  id: string
  name: string
  team: string
  values: Partial<Record<ResultKey | 'lucky', number | null>>
  change: number | null
}

export function ReportsPage({ view, month }: { view: StaffView; month: MonthKey }) {
  const [period, setPeriod] = useState<'month' | 'week'>('month')
  const [team, setTeam] = useState('all')
  const history = view.history ?? {}
  const weeks = useMemo(() => [...new Set(Object.keys(history).map(weekOf))].sort().reverse(), [history])
  const [week, setWeek] = useState(weeks[0] ?? '')
  const [pickMonth, setPickMonth] = useState(month)
  const dealers = view.profiles.filter((p) => p.person.active && (team === 'all' || p.person.teamId === team))

  const rows: ReportRow[] = useMemo(() => {
    if (period === 'month') {
      return dealers.map((p: Profile) => {
        const r = p.results.find((x) => x.month === pickMonth)
        const prev = p.results.find((x) => x.month < pickMonth)
        const values: ReportRow['values'] = Object.fromEntries(REPORT_KEYS.map((k) => [k, r?.[k] ?? null]))
        values.lucky = luckyFor(p.lucky, pickMonth, view.settings.luckyPerMistake).points
        return { id: p.person.id, name: p.person.name, team: p.teamName ?? '', values, change: r?.finalScore != null && prev?.finalScore != null ? r.finalScore - prev.finalScore : null }
      })
    }
    const days = Object.keys(history).filter((d) => weekOf(d) === week).sort()
    const start = history[days[0] ?? '']
    const end = history[days.at(-1) ?? '']
    return dealers.map((p) => {
      const e = end?.[p.person.id] ?? {}
      const s = start?.[p.person.id] ?? {}
      return { id: p.person.id, name: p.person.name, team: p.teamName ?? '', values: { ...e, totalMistakes: null }, change: e.finalScore != null && s.finalScore != null ? e.finalScore - s.finalScore : null }
    })
  }, [period, dealers, pickMonth, week, history, view.settings.luckyPerMistake])

  const sorted = [...rows].sort((a, b) => (b.values.finalScore ?? -1) - (a.values.finalScore ?? -1))
  const keys: (ResultKey | 'lucky')[] = period === 'month' ? [...REPORT_KEYS, 'lucky'] : ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'evaluation', 'hours', 'lucky']
  const label = (k: ResultKey | 'lucky') => (k === 'lucky' ? t('Lucky points') : STAT_SHORT[k]!())
  const fmt = (k: ResultKey | 'lucky', v: number | null | undefined) => (v === null || v === undefined ? '–' : k === 'lucky' ? String(v) : show(k, v))
  const title = period === 'month' ? monthText(pickMonth) : week ? t('Week of {date}', { date: dateText(week) }) : ''
  const save = () => {
    const head = [t('Dealer'), 'ID', t('Team'), ...keys.map(label), period === 'month' ? t('Change since last month') : t('Change this week')]
    const body = sorted.map((r) => [r.name, r.id, r.team, ...keys.map((k) => (r.values[k] === null || r.values[k] === undefined ? null : k === 'wheel' ? Math.round(r.values[k]! * 1000) / 10 : r.values[k]!)), r.change === null ? null : Math.round(r.change * 100) / 100])
    void download(`dealer-report-${period === 'month' ? pickMonth : `week-${week}`}${team === 'all' ? '' : `-${team}`}.csv`, csv([head, ...body]))
  }
  return (
    <div className="stack-page">
      <div className="toolbar">
        <Segmented
          label={t('Period')}
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'month', label: t('Monthly'), icon: 'calendar' },
            { value: 'week', label: t('Weekly'), icon: 'chart' },
          ]}
        />
        <div className="toolbar-actions">
          {period === 'month' ? (
            <select aria-label={t('Month')} value={pickMonth} onChange={(e) => setPickMonth(e.target.value)}>
              {view.months.map((m) => (
                <option key={m} value={m}>
                  {monthText(m)}
                </option>
              ))}
            </select>
          ) : (
            <select aria-label={t('Week')} value={week} onChange={(e) => setWeek(e.target.value)}>
              {weeks.map((w) => (
                <option key={w} value={w}>
                  {t('Week of {date}', { date: dateText(w) })}
                </option>
              ))}
            </select>
          )}
          <select aria-label={t('Team')} value={team} onChange={(e) => setTeam(e.target.value)}>
            <option value="all">{t('All teams')}</option>
            {view.teams.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <Button icon="download" onClick={save} disabled={!sorted.length}>
            {t('Download CSV')}
          </Button>
        </div>
      </div>
      <Card title={`${title}, ${t('{n} dealers', { n: sorted.length })}`}>
        <p className="muted small">{period === 'month' ? t('Numbers as they stand now, including any edits made by hand.') : t('Numbers at the end of the week, and how the final score moved during it. The portal keeps one snapshot a day.')}</p>
        {period === 'week' && !weeks.length ? (
          <Empty icon="chart" title={t('No weekly data yet')}>{t('Weekly reports fill in as the portal takes its daily snapshots.')}</Empty>
        ) : (
          <div className="scroll">
            <table className="data report">
              <thead>
                <tr>
                  <th className="left name">{t('Dealer')}</th>
                  {keys.map((k) => (
                    <th key={k}>{label(k)}</th>
                  ))}
                  <th>{period === 'month' ? t('vs last month') : t('This week')}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.id}>
                    <th scope="row" className="left name">
                      <a className="person" href={`#dealer-${r.id}`}>
                        <span>
                          <b>{r.name}</b>
                          <small>
                            {r.id}
                            {r.team ? `, ${r.team}` : ''}
                          </small>
                        </span>
                      </a>
                    </th>
                    {keys.map((k) => (
                      <td key={k}>{fmt(k, r.values[k])}</td>
                    ))}
                    <td className={r.change === null ? '' : r.change >= 0 ? 'on' : 'off'}>{r.change === null ? '–' : `${r.change >= 0 ? '+' : ''}${r.change.toFixed(2)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}

/* ── Edit a dealer's numbers ────────────────────────────── */

const EDIT_KEYS: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'totalMistakes', 'evaluation', 'hours']

export function EditStatsModal({ view, profile, month, act, onClose }: { view: StaffView; profile: Profile; month: MonthKey; act: Act; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const r = profile.results.find((x) => x.month === month)
  const shown = (k: ResultKey) => {
    const v = r?.[k] ?? null
    return v === null ? '' : k === 'wheel' ? String(Math.round(v * 1000) / 10) : String(v)
  }
  const [form, setForm] = useState<Record<string, string>>(() => Object.fromEntries(EDIT_KEYS.map((k) => [k, shown(k)])))
  const edited = profile.edited[month] ?? []
  const save = async () => {
    const values: Partial<Record<ResultKey, number | null>> = {}
    for (const k of EDIT_KEYS) {
      if (form[k] === shown(k)) continue
      const raw = form[k]!.trim().replace(',', '.')
      values[k] = raw === '' ? null : k === 'wheel' ? Number(raw) / 100 : Number(raw)
    }
    if (!Object.keys(values).length) return onClose()
    if (await run({ type: 'stats.edit', dealerId: profile.person.id, month, values }, t('Saved. Everyone sees the new numbers now.'))) onClose()
  }
  return (
    <Modal title={t('Edit {name}, {month}', { name: profile.person.name, month: monthText(month) })} onClose={onClose} wide>
      <p className="muted">{t('A number you change here replaces the sheet’s number everywhere, including the ranking, until you undo it. Leave a box as it is to keep the sheet’s number.')}</p>
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {EDIT_KEYS.map((k) => (
          <Field key={k} label={`${STAT[k]!()}${k === 'wheel' ? ', %' : ''}`} hint={edited.includes(k) ? t('Edited by hand') : k === 'totalMistakes' ? t('Worked out from lucky points unless you set it') : undefined}>
            {(id) => <input id={id} inputMode="decimal" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={edited.includes(k) ? 'edited' : ''} />}
          </Field>
        ))}
        <div className="full">
          <ErrorLine error={error} />
        </div>
        <div className="full modal-actions">
          {edited.length > 0 && (
            <Button
              type="button"
              kind="ghost"
              icon="history"
              onClick={async () => {
                if (await run({ type: 'stats.clear', dealerId: profile.person.id, month }, t('Back to the sheet’s numbers'))) onClose()
              }}
            >
              {t('Undo all edits for this month')}
            </Button>
          )}
          <Button type="button" kind="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" busy={busy}>
            {t('Save')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/* ── Company logo ───────────────────────────────────────── */

export function BrandCard({ view, act, name }: { view: StaffView; act: Act; name: string }) {
  const { run, busy, error } = useRun(act)
  const [local, setLocal] = useState<string | null>(null)
  const pick = (file: File | undefined) => {
    if (!file) return
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setLocal('bad-type')
    if (file.size > 1_500_000) return setLocal('too-big')
    const reader = new FileReader()
    reader.onload = () => void run({ type: 'brand.logo', logo: String(reader.result) }, t('Logo saved. It shows everywhere now.')).then(() => setLocal(null))
    reader.readAsDataURL(file)
  }
  return (
    <Card title={t('Company logo')} className="brand-card">
      <p className="muted small">{t('Shown in the sidebar, on the sign-in page and on the loading screen. A logo on a dark background looks best. PNG, JPG or WebP, up to 1.5 MB.')}</p>
      <div className="brand-preview">{view.brandLogo ? <LogoPlate src={view.brandLogo} name={name} height={72} /> : <span className="muted">{t('No logo yet. The portal’s own mark is used.')}</span>}</div>
      {local === 'bad-type' && <ErrorLine error={t('Use a PNG, JPG or WebP picture.')} />}
      {local === 'too-big' && <ErrorLine error={t('That picture is over 1.5 MB.')} />}
      <ErrorLine error={error} />
      <div className="row-actions">
        <label className={`btn secondary${busy ? ' busy' : ''}`}>
          <Icon name="image" size={17} />
          <span>{view.brandLogo ? t('Replace logo') : t('Upload logo')}</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        {view.brandLogo && (
          <Button kind="ghost" icon="trash" onClick={() => run({ type: 'brand.logo', logo: null }, t('Logo removed'))}>
            {t('Remove')}
          </Button>
        )}
      </div>
    </Card>
  )
}
