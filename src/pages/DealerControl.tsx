import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { PAGE_NAMES, type Action } from '../../shared/actions.ts'
import type { Access, EvalEdit, Evaluation, MonthKey, PageKey, Profile, StaffView } from '../../shared/types.ts'
import { ago, month as monthText, sheetWord, t } from '../i18n.ts'
import type { Portal } from '../portal.ts'
import { Icon, type IconName } from '../ui/icons.tsx'
import { Button, Card, Field, Modal, Pill, Switch, useToast } from '../ui/kit.tsx'
import { PersonModal, REASONS } from './Admin.tsx'
import { EditStatsModal, ErrorLine, useRun } from './Control.tsx'

type Act = Portal['act']
type Open = 'stats' | 'evaluation' | 'lucky' | 'notice' | 'account' | null

const PAGE_HINT: Record<PageKey, () => string> = {
  ranking: () => t('The ranking page, their place and the top 10'),
  topStats: () => t('Opening a top 10 name to see PODs, wheel and mistakes'),
  evaluations: () => t('Evaluation forms, comments and photos'),
  lucky: () => t('The lucky points page and history'),
}
const PAGES = Object.keys(PAGE_NAMES) as PageKey[]

/** Switches for what dealers see: for everyone, or for one dealer on top of that. */
export function AccessSwitches({ access, dealerId, act }: { access: Access; dealerId: string | null; act: Act }) {
  const { run, busy, error } = useRun(act)
  const own = dealerId ? (access.people[dealerId] ?? []) : access.all
  const toggle = (k: PageKey, on: boolean) => run({ type: 'access.set', dealerId, hidden: on ? own.filter((x) => x !== k) : [...own, k] }, on ? t('Switched on') : t('Switched off'))
  return (
    <div className="switches">
      {PAGES.map((k) => {
        const offForAll = !!dealerId && access.all.includes(k)
        return <Switch key={k} label={t(PAGE_NAMES[k])} hint={offForAll ? t('Off for all dealers, in Rules') : PAGE_HINT[k]()} on={!offForAll && !own.includes(k)} disabled={busy || offForAll} onChange={(on) => void toggle(k, on)} />
      })}
      <ErrorLine error={error} />
    </div>
  )
}

/** Everything an operations manager can do to one dealer's portal, in one place. */
export function DealerControl({ view, profile, month, now, portal, onViewAs }: { view: StaffView; profile: Profile; month: MonthKey; now: number; portal: Portal; onViewAs: (id: string) => void }) {
  const [open, setOpen] = useState<Open>(null)
  const [more, setMore] = useState(false)
  const [reading, setReading] = useState(false)
  const toast = useToast()
  const p = profile.person
  const om = view.role === 'om'
  const sheet = view.sync?.sheets[p.id]
  const ev = profile.evaluations.find((e) => e.month === month)
  const off = view.access?.people[p.id]?.length ?? 0
  const close = () => setOpen(null)
  const read = async () => {
    setReading(true)
    const res = await portal.sheets.read(p.id)
    setReading(false)
    toast(res.error ? { title: t(res.error), tone: 'bad' } : { title: t('Sheet read again'), tone: 'good' })
  }
  const actions: { icon: IconName; label: string; note: string; run: () => void; disabled?: boolean }[] = [
    { icon: 'eye', label: t('See their portal'), note: t('Exactly what they see'), run: () => onViewAs(p.id), disabled: !p.active },
    ...(om
      ? [
          { icon: 'edit' as const, label: t('Edit stats'), note: profile.edited[month]?.length ? t('{n} edited by hand', { n: profile.edited[month]!.length }) : t('Score, PODs, mistakes'), run: () => setOpen('stats') },
          { icon: 'clipboard' as const, label: t('Edit evaluation'), note: ev ? (ev.hidden ? t('Hidden from them') : ev.edited ? t('Edited by hand') : t('Score, ticks, comment')) : t('None this month'), run: () => setOpen('evaluation'), disabled: !ev },
          { icon: 'clover' as const, label: t('Lucky points'), note: t('Add or take away'), run: () => setOpen('lucky') },
          { icon: 'megaphone' as const, label: t('Send a notice'), note: t('Only to them'), run: () => setOpen('notice') },
          { icon: 'key' as const, label: t('Account'), note: t('Password, team, sheet'), run: () => setOpen('account') },
        ]
      : []),
  ]
  return (
    <section className="control span-all" aria-label={t('Portal control')}>
      <header>
        <div className="control-state">
          {p.active ? <Pill tone="good" icon="check">{t('Account active')}</Pill> : <Pill tone="bad">{t('Turned off')}</Pill>}
          {om && (
            <span className={sheet?.problems.length ? 'bad-text' : 'muted'}>
              <Icon name="sync" size={14} />
              {!p.sheetId ? t('No sheet linked') : sheet?.problems.length ? sheet.problems[0] : t('Sheet read {ago}', { ago: ago(sheet?.at ?? null, now) })}
            </span>
          )}
        </div>
        {om && (
          <div className="row-actions">
            {p.sheetId && (
              <Button kind="ghost" icon="sync" busy={reading} onClick={read}>
                {reading ? t('Reading…') : t('Read sheet now')}
              </Button>
            )}
            <button className="btn ghost" aria-expanded={more} onClick={() => setMore(!more)}>
              <Icon name="sliders" size={17} />
              <span>{off ? t('What they see ({n} off)', { n: off }) : t('What they see')}</span>
            </button>
          </div>
        )}
      </header>
      <div className="control-grid">
        {actions.map((a) => (
          <button key={a.label} onClick={a.run} disabled={a.disabled}>
            <span className="control-icon">
              <Icon name={a.icon} size={19} />
            </span>
            <span>
              <b>{a.label}</b>
              <small>{a.note}</small>
            </span>
          </button>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {more && view.access && (
          <motion.div className="control-more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
            <AccessSwitches access={view.access} dealerId={p.id} act={portal.act} />
          </motion.div>
        )}
      </AnimatePresence>
      {open === 'stats' && <EditStatsModal view={view} profile={profile} month={month} act={portal.act} onClose={close} />}
      {open === 'evaluation' && ev && <EvaluationModal profile={profile} evaluation={ev} act={portal.act} onClose={close} />}
      {open === 'lucky' && <LuckyModal profile={profile} act={portal.act} onClose={close} />}
      {open === 'notice' && <NoticeModal profile={profile} act={portal.act} onClose={close} />}
      {open === 'account' && <PersonModal view={view} act={portal.act} person={p} onClose={close} />}
    </section>
  )
}

function EvaluationModal({ profile, evaluation, act, onClose }: { profile: Profile; evaluation: Evaluation; act: Act; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const key = (s: string, i: string) => `${s}|${i}`
  const [score, setScore] = useState(evaluation.score === null ? '' : String(evaluation.score))
  const [comment, setComment] = useState(evaluation.comment)
  const [items, setItems] = useState<Record<string, boolean>>(() => Object.fromEntries(evaluation.sections.flatMap((s) => s.items.map((i) => [key(s.name, i.name), i.ok === true]))))
  const [photos, setPhotos] = useState<string[]>(evaluation.images.filter((i) => i.hidden).map((i) => i.src))
  const [hidden, setHidden] = useState(!!evaluation.hidden)
  const save = async () => {
    const raw = score.trim().replace(',', '.')
    const edit: EvalEdit = { score: raw === '' ? null : Number(raw), comment, items, hiddenPhotos: photos, hidden }
    if (await run({ type: 'evaluation.edit', dealerId: profile.person.id, month: evaluation.month, edit }, t('Saved. The dealer sees it now.'))) onClose()
  }
  return (
    <Modal title={t('Evaluation of {name}, {month}', { name: profile.person.name, month: monthText(evaluation.month) })} onClose={onClose} wide>
      <p className="muted">{t('Your version replaces the sheet’s version in the portal until you undo it. The Google Sheet is never changed.')}</p>
      <form
        className="eval-edit"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <Field label={`${t('Evaluation')}, %`}>{(id) => <input id={id} inputMode="decimal" value={score} onChange={(e) => setScore(e.target.value)} />}</Field>
        <div className="eval-edit-items">
          {evaluation.sections.map((s) => (
            <fieldset key={s.name}>
              <legend>{sheetWord(s.name)}</legend>
              {s.items.map((i) => (
                <label key={i.name} className="check">
                  <input type="checkbox" checked={items[key(s.name, i.name)] ?? false} onChange={(e) => setItems({ ...items, [key(s.name, i.name)]: e.target.checked })} />
                  <span>{sheetWord(i.name)}</span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        <Field label={t('From the team manager')}>{(id) => <textarea id={id} rows={5} maxLength={6000} value={comment} onChange={(e) => setComment(e.target.value)} />}</Field>
        {evaluation.images.length > 0 && (
          <div className="field">
            <span className="field-label">{t('Photos the dealer sees')}</span>
            <ul className="photo-pick">
              {evaluation.images.map((img, i) => {
                const on = !photos.includes(img.src)
                return (
                  <li key={img.src + i}>
                    <button type="button" aria-pressed={on} aria-label={`${t('Photo {i} of {n}', { i: i + 1, n: evaluation.images.length })}`} onClick={() => setPhotos(on ? [...photos, img.src] : photos.filter((x) => x !== img.src))}>
                      <img src={img.src} alt="" />
                      <Icon name={on ? 'eye' : 'eyeOff'} size={16} />
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <Switch label={t('Show this evaluation to the dealer')} on={!hidden} onChange={(on) => setHidden(!on)} />
        <ErrorLine error={error} />
        <div className="modal-actions">
          {evaluation.edited && (
            <Button
              type="button"
              kind="ghost"
              icon="history"
              onClick={async () => {
                if (await run({ type: 'evaluation.clear', dealerId: profile.person.id, month: evaluation.month }, t('Back to the sheet’s version'))) onClose()
              }}
            >
              {t('Undo my changes')}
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

function LuckyModal({ profile, act, onClose }: { profile: Profile; act: Act; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const today = new Date().toLocaleDateString('en-CA')
  const [form, setForm] = useState({ points: '24', reason: REASONS[0]!, date: today })
  return (
    <Modal title={t('Lucky points for {name}', { name: profile.person.name })} onClose={onClose}>
      <form
        className="form-grid"
        onSubmit={async (e) => {
          e.preventDefault()
          if (await run({ type: 'lucky.add', dealerId: profile.person.id, points: Number(form.points), reason: form.reason, date: form.date }, t('Lucky points added'))) onClose()
        }}
      >
        <Field label={t('Points')} hint={t('Use a minus to take points away.')}>
          {(id) => <input id={id} type="number" step="1" min="-240" max="240" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required />}
        </Field>
        <Field label={t('Date')}>{(id) => <input id={id} type="date" max={today} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} required />}</Field>
        <div className="full">
          <Field label={t('Reason')}>
            {(id) => (
              <>
                <input id={id} list={`${id}-list`} maxLength={80} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
                <datalist id={`${id}-list`}>
                  {REASONS.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <ErrorLine error={error} />
        </div>
        <div className="full modal-actions">
          <Button type="button" kind="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" icon="plus" busy={busy}>
            {t('Add points')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

function NoticeModal({ profile, act, onClose }: { profile: Profile; act: Act; onClose: () => void }) {
  const { run, busy, error } = useRun(act)
  const [form, setForm] = useState({ title: '', body: '', urgent: false })
  return (
    <Modal title={t('Notice to {name}', { name: profile.person.name })} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (await run({ type: 'notice.create', title: form.title, body: form.body, audience: 'people', people: [profile.person.id], priority: form.urgent ? 'urgent' : 'normal', pinned: false }, t('Notice sent'))) onClose()
        }}
      >
        <Field label={t('Title')}>{(id) => <input id={id} value={form.title} maxLength={90} onChange={(e) => setForm({ ...form, title: e.target.value })} required />}</Field>
        <Field label={t('Message')}>{(id) => <textarea id={id} rows={4} value={form.body} maxLength={1200} onChange={(e) => setForm({ ...form, body: e.target.value })} required />}</Field>
        <Switch label={t('Urgent')} hint={t('Red bar on their home page until read')} on={form.urgent} onChange={(urgent) => setForm({ ...form, urgent })} />
        <ErrorLine error={error} />
        <div className="modal-actions">
          <Button type="button" kind="secondary" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" icon="send" kind={form.urgent ? 'danger' : 'primary'} busy={busy}>
            {t('Send notice')}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function AccessCard({ access, act }: { access: Access; act: Act }) {
  const some = Object.values(access.people).filter((x) => x.length).length
  return (
    <Card title={t('What dealers can see')}>
      <p className="muted small">{t('Applies to every dealer at once. To switch something off for one dealer only, open their profile.')}</p>
      <AccessSwitches access={access} dealerId={null} act={act} />
      {some > 0 && <p className="muted small">{t('Dealers with their own settings: {n}', { n: some })}</p>}
    </Card>
  )
}
