import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { ROLE_NAMES, sheetIdFrom } from '../../shared/actions.ts'
import { show } from '../../shared/metrics.ts'
import type { FoundSheet, ResultKey, StaffView } from '../../shared/types.ts'
import { ago, month as monthText, plural, STAT_SHORT, t } from '../i18n.ts'
import type { Portal } from '../portal.ts'
import { Icon } from '../ui/icons.tsx'
import { Button, Card, copyText, Empty, Field, Pill, useToast } from '../ui/kit.tsx'
import { ErrorLine, useRun } from './Control.tsx'

const LATEST: ResultKey[] = ['finalScore', 'bjPod', 'baPod', 'wheel', 'mistakes', 'evaluation', 'hours']
const linkOf = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`

/** Is the reader well? Shared by the overview and the Google Sheets page. */
export function readerState(view: StaffView, now: number) {
  const r = view.reader
  const last = r?.lastLook ?? view.syncedAt
  const waiting = r?.mode === 'script' && !last
  const stale = !last || now - last > 3 * 60_000
  return { last, bad: !!r?.error || (stale && !waiting), waiting, busy: (r?.reading ?? 0) > 0 }
}

export function ReaderStrip({ view, now, children }: { view: StaffView; now: number; children?: React.ReactNode }) {
  const r = view.reader
  const { last, bad, waiting } = readerState(view, now)
  const linked = view.people.filter((p) => p.role === 'dealer' && p.active && p.sheetId).length
  return (
    <div className={`reader ${bad ? 'bad' : waiting ? 'warn' : 'good'}`}>
      <span className="reader-orb" aria-hidden="true">
        {!bad && !waiting && <span className="reader-wave" />}
        <Icon name={bad || waiting ? 'alert' : 'sync'} size={22} />
      </span>
      <div>
        <b>{waiting ? t('No sheets are being read yet') : bad ? t('Reading has stopped') : r?.reading ? plural(r.reading, { en: ['Reading {n} changed sheet', 'Reading {n} changed sheets'], lv: ['Nolasa {n} mainītu tabulu', 'Nolasa {n} mainītas tabulas'], ru: ['Читает {n} изменённую таблицу', 'Читает {n} изменённые таблицы', 'Читает {n} изменённых таблиц'] }) : plural(linked, { en: ['Reading {n} sheet live', 'Reading {n} sheets live'], lv: ['Tiešsaistē lasa {n} tabulu', 'Tiešsaistē lasa {n} tabulas'], ru: ['Читает {n} таблицу онлайн', 'Читает {n} таблицы онлайн', 'Читает {n} таблиц онлайн'] })}</b>
        <small>
          {r?.error ? r.error : waiting ? t('Follow the steps below to connect Google Sheets.') : `${t('Last look {ago}', { ago: ago(last, now) })}. ${t('Looks every {n} seconds.', { n: r?.every ?? 60 })}${r?.oldest ? ` ${t('Every sheet read in full within the last {n} seconds.', { n: Math.max(1, Math.ceil((now - r.oldest) / 1000)) })}` : ''}`}
        </small>
      </div>
      {children}
    </div>
  )
}

function Found({ s, view }: { s: FoundSheet; view: StaffView }) {
  const r = s.latest
  return (
    <div className="found">
      <header>
        <div>
          <b>{s.name ?? t('No name found')}</b>
          <small>
            {s.gpId ?? t('No GP ID found')}
            {s.title ? `, ${s.title}` : ''}
          </small>
        </div>
        {s.linkedTo ? <Pill tone="good" icon="check">{t('Linked to {id}', { id: s.linkedTo })}</Pill> : s.match ? <Pill tone="brass">{t('Matches {name}', { name: view.people.find((p) => p.id === s.match)?.name ?? s.match })}</Pill> : null}
      </header>
      {r && (
        <>
          <p className="found-month">
            {monthText(r.month)} <span className="muted">({plural(s.months.length, { en: ['{n} month in the sheet', '{n} months in the sheet'], lv: ['{n} mēnesis tabulā', '{n} mēneši tabulā'], ru: ['{n} месяц в таблице', '{n} месяца в таблице', '{n} месяцев в таблице'] })})</span>
          </p>
          <dl>
            {LATEST.map((k) => (
              <div key={k}>
                <dt>{STAT_SHORT[k]!()}</dt>
                <dd>{show(k, r[k])}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {s.evaluations.length > 0 && <p className="muted small">{t('Evaluations found: {list}', { list: s.evaluations.map((e) => `${monthText(e.month, true)} ${e.score ?? '–'}%`).join(', ') })}</p>}
      {s.problems.length > 0 && (
        <ul className="problems">
          {s.problems.map((p) => (
            <li key={p}>
              <Icon name="alert" size={15} />
              {p}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function SheetsPage({ view, portal, now }: { view: StaffView; portal: Portal; now: number }) {
  const sync = view.sync!
  const reader = view.reader!
  const toast = useToast()
  const { run, busy, error } = useRun(portal.act)
  const [link, setLink] = useState('')
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<{ found?: FoundSheet; error?: string } | null>(null)
  const [finding, setFinding] = useState(false)
  const [found, setFound] = useState<{ found?: FoundSheet[]; more?: number; error?: string } | null>(null)
  const [linking, setLinking] = useState(false)
  const [team, setTeam] = useState(view.teams[0]?.id ?? '')
  const [made, setMade] = useState<{ id: string; name: string; password: string }[]>([])
  const [lucky, setLucky] = useState(view.settings.luckySheetId ? linkOf(view.settings.luckySheetId) : '')
  const [copied, setCopied] = useState(false)
  const [readingAll, setReadingAll] = useState(false)
  const google = reader.mode !== 'script'

  const dealers = view.people.filter((p) => p.role === 'dealer' && p.active)
  const rows = dealers
    .map((p) => ({ p, s: sync.sheets[p.id] }))
    .sort((a, b) => (b.s?.problems.length ?? 0) - (a.s?.problems.length ?? 0) || Number(!!a.p.sheetId) - Number(!!b.p.sheetId) || a.p.name.localeCompare(b.p.name))
  // Links made since the search are taken off the list.
  const used = new Set(view.people.map((p) => p.sheetId))
  const free = (found?.found ?? []).filter((s) => !used.has(s.sheetId))
  const ready = free.filter((s) => s.gpId && s.name)

  const linkAll = async () => {
    setLinking(true)
    const fresh: typeof made = []
    let failed = 0
    for (const s of ready) {
      const old = s.match ? view.people.find((p) => p.id === s.match) : null
      const res = await portal.act(old ? { type: 'person.update', person: { ...old, sheetId: s.sheetId } } : { type: 'person.create', person: { id: s.gpId!, name: s.name!, role: 'dealer', teamId: team || null, sheetId: s.sheetId } })
      if (res.error) failed++
      else if (res.password) fresh.push({ id: s.gpId!, name: s.name!, password: res.password })
    }
    setLinking(false)
    setMade((m) => [...m, ...fresh])
    toast(failed ? { title: t('{n} could not be linked', { n: failed }), tone: 'bad' } : { title: t('Sheets linked: {n}', { n: ready.length }), tone: 'good' })
  }

  return (
    <div className="page-grid">
      <Card className="span-all reader-card">
        <ReaderStrip view={view} now={now}>
          {google && (
            <Button
              kind="secondary"
              icon="sync"
              busy={readingAll}
              onClick={async () => {
                setReadingAll(true)
                const res = await portal.sheets.read()
                setReadingAll(false)
                toast(res.error ? { title: t(res.error), tone: 'bad' } : { title: t('Every sheet was read again'), tone: 'good' })
              }}
            >
              {readingAll ? t('Reading…') : t('Read all now')}
            </Button>
          )}
        </ReaderStrip>
        <ul className="reader-facts">
          <li>
            <Icon name="lock" size={16} />
            <span>{t('Read only. The portal has no permission to change a sheet.')}</span>
          </li>
          <li>
            <Icon name="bolt" size={16} />
            <span>{t('Changed sheets are read within seconds. All the others are read again in full, round the clock.')}</span>
          </li>
          <li>
            <Icon name="check" size={16} />
            <span>{t('Every tab, column and tick box is read, then checked a second time by LSK.')}</span>
          </li>
        </ul>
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

      <div className="col-main">
        <Card title={t('Test a sheet')}>
          <p className="muted small">{t('Paste a dealer’s sheet link to see what the portal would read from it. Nothing is saved.')}</p>
          <form
            className="inline-form"
            onSubmit={async (e) => {
              e.preventDefault()
              setChecking(true)
              setChecked(null)
              setChecked(await portal.sheets.check(link))
              setChecking(false)
            }}
          >
            <input aria-label={t('Google Sheet link')} value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" inputMode="url" required />
            <Button type="submit" icon="search" busy={checking}>
              {checking ? t('Reading…') : t('Test')}
            </Button>
          </form>
          <AnimatePresence mode="wait">
            {checked && (
              <motion.div key={checked.found?.sheetId ?? 'error'} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {view.sample && checked.found && <p className="muted small">{t('The demo has no real sheets, so this is a made-up example.')}</p>}
                {checked.found ? <Found s={checked.found} view={view} /> : <ErrorLine error={checked.error ?? null} />}
              </motion.div>
            )}
          </AnimatePresence>
        </Card>

        <Card
          title={t('Find shared sheets')}
          action={
            <Button
              kind="secondary"
              icon="search"
              busy={finding}
              onClick={async () => {
                setFinding(true)
                setFound(await portal.sheets.discover())
                setFinding(false)
              }}
            >
              {finding ? t('Looking…') : t('Find sheets')}
            </Button>
          }
        >
          <p className="muted small">{t('Finds every sheet shared with the reader and links each one to the dealer with the same GP ID. New dealers get an account.')}</p>
          {found?.error && <ErrorLine error={found.error} />}
          {found && !found.error && !free.length && !made.length && <Empty icon="check" title={t('Every shared dealer sheet is linked')} />}
          {free.length > 0 && (
            <>
              <ul className="found-list">
                {free.map((s, i) => (
                  <motion.li key={s.sheetId} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                    <div>
                      <b>{s.name ?? s.title}</b>
                      <small>
                        {s.gpId ?? t('No GP ID found')}
                        {s.latest?.finalScore != null ? `, ${t('final score {n}', { n: show('finalScore', s.latest.finalScore) })}` : ''}
                      </small>
                    </div>
                    {s.match ? <Pill tone="brass">{t('Link to {id}', { id: s.match })}</Pill> : s.gpId && s.name ? <Pill tone="good" icon="plus">{t('New dealer')}</Pill> : <Pill tone="warn">{t('Cannot link')}</Pill>}
                  </motion.li>
                ))}
              </ul>
              {found?.more ? <p className="muted small">{t('{n} more after these. Search again once they are linked.', { n: found.more })}</p> : null}
              {ready.length > 0 && (
                <div className="found-actions">
                  {ready.some((s) => !s.match) && view.teams.length > 0 && (
                    <Field label={t('Team for new dealers')}>
                      {(id) => (
                        <select id={id} value={team} onChange={(e) => setTeam(e.target.value)}>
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
                  <Button icon="check" busy={linking} onClick={linkAll}>
                    {t('Link them ({n})', { n: ready.length })}
                  </Button>
                </div>
              )}
            </>
          )}
          {made.length > 0 && (
            <div className="made">
              <p>
                <b>{t('Temporary passwords')}</b>
              </p>
              <p className="muted small">{t('Give each person theirs in person. They are shown only now, and everyone chooses their own at the first sign-in.')}</p>
              <ul>
                {made.map((m) => (
                  <li key={m.id}>
                    <span>
                      {m.name} <small className="muted">{m.id}</small>
                    </span>
                    <code>{m.password}</code>
                  </li>
                ))}
              </ul>
              <Button kind="secondary" icon="copy" onClick={async () => toast({ title: (await copyText(made.map((m) => `${m.id}\t${m.name}\t${m.password}`).join('\n'))) ? t('Copied') : t('Copying is blocked in this browser'), tone: 'neutral' })}>
                {t('Copy the list')}
              </Button>
            </div>
          )}
        </Card>
      </div>

      <div className="col-side">
        <Card title={t('Connect')}>
          {google ? (
            <>
              <p className="small">{t('Share each dealer’s sheet, or the whole Drive folder, with this address as Viewer:')}</p>
              <div className="secret">
                <code>{reader.email}</code>
                <Button kind="secondary" icon="copy" onClick={async () => setCopied(await copyText(reader.email ?? ''))}>
                  {copied ? t('Copied') : t('Copy')}
                </Button>
              </div>
              <p className="muted small">{t('Sheets shared with the reader: {n}', { n: reader.seen })}</p>
            </>
          ) : (
            <ol className="steps">
              <li>{t('In Google Cloud, make a project and switch on the Google Drive API and the Google Sheets API.')}</li>
              <li>{t('Make a service account and download its JSON key.')}</li>
              <li>
                {t('Put the key on the server and set GOOGLE_KEY to its path.')} <code>GOOGLE_KEY=./google-key.json</code>
              </li>
              <li>{t('Restart the portal. The address to share the sheets with appears here.')}</li>
            </ol>
          )}
        </Card>
        <Card title={t('Lucky points sheet')}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              let id: string | null = null
              try {
                id = sheetIdFrom(lucky)
              } catch {
                id = lucky
              }
              void run({ type: 'settings.update', settings: { ...view.settings, luckySheetId: id } }, t('Saved'))
            }}
          >
            <Field label={t('Google Sheet link')} hint={t('A sheet with a tab called Lucky points: Date, GP ID, Points.')}>
              {(id) => <input id={id} value={lucky} onChange={(e) => setLucky(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" inputMode="url" />}
            </Field>
            <ErrorLine error={error} />
            <Button type="submit" kind="secondary" busy={busy}>
              {t('Save')}
            </Button>
          </form>
        </Card>
      </div>

      <Card title={t('Dealer sheets ({a} of {b} linked)', { a: dealers.filter((d) => d.sheetId).length, b: dealers.length })} className="span-all">
        <div className="scroll">
          <table className="data">
            <thead>
              <tr>
                <th className="left name">{t(ROLE_NAMES.dealer)}</th>
                <th className="left">{t('Sheet')}</th>
                <th className="left">{t('Last read')}</th>
                <th className="left">{t('Read in full')}</th>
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
                      <Pill tone="good" icon="check">
                        {t('Linked')}
                      </Pill>
                    ) : (
                      <a className="link" href={linkOf(p.sheetId)} target="_blank" rel="noreferrer noopener">
                        {t('Open sheet')} <Icon name="external" size={13} />
                      </a>
                    )}
                  </td>
                  <td className="left muted">{s?.at ? ago(s.at, now) : t('Not yet')}</td>
                  <td className="left muted">{s?.tabs ? t('{tabs} tabs, {cells} cells', { tabs: s.tabs, cells: s.cells ?? 0 }) : '–'}</td>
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
