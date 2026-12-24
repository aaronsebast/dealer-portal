import { addFeed, luckyEvent } from './ingest.ts'
import { METRICS, TARGET_KEYS } from './metrics.ts'
import type { Announcement, Data, FeedEvent, Person, Role, Settings, Team } from './types.ts'

export type Action =
  | { type: 'lucky.add'; dealerId: string; points: number; reason: string; date: string }
  | { type: 'lucky.remove'; id: string }
  | { type: 'settings.update'; settings: Settings }
  | { type: 'notice.create'; title: string; body: string; audience: string; pinned: boolean }
  | { type: 'notice.delete'; id: string }
  | { type: 'person.create'; person: Omit<Person, 'active'> }
  | { type: 'person.update'; person: Person }
  | { type: 'person.reset'; id: string }
  | { type: 'team.save'; team: Team }
  | { type: 'team.delete'; id: string }

export class ActionError extends Error {}

export interface Context {
  now: number
  id: () => string
  /** Today in the studio's time zone, YYYY-MM-DD. */
  today: string
}

export interface Outcome {
  data: Data
  audit: string
  /** Account work the server must do after the data change. */
  account?: { create?: string; reset?: string; signOut?: string }
}

const fail = (message: string): never => {
  throw new ActionError(message)
}

const text = (value: unknown, label: string, min: number, max: number) => {
  const t = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (t.length < min) fail(min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`)
  if (t.length > max) fail(`${label} must be ${max} characters or fewer.`)
  return t
}

export const ROLE_NAMES: Record<Role, string> = { dealer: 'Dealer', tm: 'Team manager', om: 'Operations manager' }

/** Accepts a whole Google Sheets link or just the ID. */
export function sheetIdFrom(input: string | null | undefined): string | null {
  const t = (input ?? '').trim()
  if (!t) return null
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(t) ?? /^([a-zA-Z0-9_-]{20,})$/.exec(t)
  return m ? m[1]! : fail('That does not look like a Google Sheets link.')
}

const ID = /^[A-Z]{1,4}-?\d{1,5}$/

function checkPerson(data: Data, p: Omit<Person, 'active'>, isNew: boolean) {
  const id = text(p.id, 'ID', 2, 12).toUpperCase()
  if (!ID.test(id)) fail('IDs look like GP-27 or TM-02: letters, an optional dash, then numbers.')
  if (isNew && data.people.some((x) => x.id === id)) fail(`${id} already exists.`)
  if (!['dealer', 'tm', 'om'].includes(p.role)) fail('Choose a role.')
  if (p.teamId && !data.teams.some((t) => t.id === p.teamId)) fail('That team no longer exists.')
  const sheetId = sheetIdFrom(p.sheetId)
  const clash = sheetId && data.people.find((x) => x.sheetId === sheetId && x.id !== id)
  if (clash) fail(`That sheet is already linked to ${clash.name} (${clash.id}).`)
  return { id, name: text(p.name, 'Name', 2, 60), role: p.role, teamId: p.teamId || null, sheetId }
}

const activeManagers = (people: Person[]) => people.filter((p) => p.role === 'om' && p.active)

/** Every change made in the portal goes through here, for the server and the demo alike. */
export function applyAction(data: Data, actor: Person, action: Action, ctx: Context): Outcome {
  const om = actor.role === 'om'
  const tm = actor.role === 'tm'
  if (!om && !(tm && action.type.startsWith('notice.'))) fail('Only operations managers can do that.')
  const nameOf = (id: string) => data.people.find((p) => p.id === id)?.name ?? id
  const feed = (e: Omit<FeedEvent, 'id' | 'at'>) => ({ ...e, id: ctx.id(), at: ctx.now })
  const done = (next: Data, audit: string, events: FeedEvent[] = [], account?: Outcome['account']): Outcome => ({
    data: addFeed({ ...next, updatedAt: ctx.now }, events),
    audit,
    account,
  })

  switch (action.type) {
    case 'lucky.add': {
      const dealer = data.people.find((p) => p.id === action.dealerId && p.role === 'dealer')
      if (!dealer) fail('Choose a dealer.')
      const points = Number(action.points)
      if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 240) fail('Points must be a whole number from -240 to 240, and not 0.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(action.date) || action.date > ctx.today) fail('Choose a date that is not in the future.')
      const entry = { id: ctx.id(), dealerId: dealer!.id, date: action.date, points, reason: text(action.reason, 'Reason', 2, 80), by: actor.name, source: 'portal' as const }
      return done({ ...data, lucky: [...data.lucky, entry] }, `Gave ${points} lucky points to ${dealer!.name} (${entry.reason})`, [luckyEvent(entry, dealer!.name, ctx.now, ctx.id())])
    }
    case 'lucky.remove': {
      const entry = data.lucky.find((e) => e.id === action.id)
      if (!entry) fail('That entry is already gone.')
      if (entry!.source === 'sheet') fail('This entry comes from the Google Sheet. Remove it there.')
      return done({ ...data, lucky: data.lucky.filter((e) => e.id !== action.id) }, `Removed ${entry!.points} lucky points from ${nameOf(entry!.dealerId)} (${entry!.reason})`)
    }
    case 'settings.update': {
      const s = action.settings
      const targets = { ...data.settings.targets }
      const changes: string[] = []
      for (const key of TARGET_KEYS) {
        const value = Number(s.targets?.[key]?.value)
        if (!Number.isFinite(value) || value <= 0 || (key === 'wheel' && value >= 1)) fail(`${METRICS[key].label} target must be a positive number${key === 'wheel' ? ' below 100%' : ''}.`)
        if (value !== targets[key].value) changes.push(`${METRICS[key].label} target ${METRICS[key].format(targets[key].value)} to ${METRICS[key].format(value)}`)
        targets[key] = { ...targets[key], value }
      }
      const per = Number(s.luckyPerMistake)
      if (!Number.isInteger(per) || per < 1 || per > 1000) fail('Lucky points per mistake must be a whole number from 1 to 1000.')
      if (per !== data.settings.luckyPerMistake) changes.push(`lucky points per mistake ${data.settings.luckyPerMistake} to ${per}`)
      if (!changes.length) fail('Nothing changed.')
      const summary = changes.join(', ')
      return done({ ...data, settings: { targets, luckyPerMistake: per } }, `Changed ${summary}`, [
        feed({ dealerId: null, name: actor.name, kind: 'rules', tone: 'neutral', text: `Rules updated: ${summary}` }),
      ])
    }
    case 'notice.create': {
      const audience = action.audience === 'all' ? 'all' : action.audience
      if (tm && audience !== actor.teamId) fail('Team managers can post to their own team only.')
      if (audience !== 'all' && !data.teams.some((t) => t.id === audience)) fail('Choose who should see this notice.')
      const notice: Announcement = {
        id: ctx.id(),
        title: text(action.title, 'Title', 3, 90),
        body: text(action.body, 'Message', 3, 1200),
        at: ctx.now,
        by: actor.name,
        byId: actor.id,
        audience,
        pinned: om && Boolean(action.pinned),
      }
      const team = data.teams.find((t) => t.id === audience)?.name
      return done({ ...data, announcements: [notice, ...data.announcements].slice(0, 200) }, `Posted "${notice.title}" to ${team ?? 'everyone'}`, [
        feed({ dealerId: null, name: actor.name, kind: 'notice', tone: 'neutral', text: `New notice: ${notice.title}` }),
      ])
    }
    case 'notice.delete': {
      const notice = data.announcements.find((n) => n.id === action.id)
      if (!notice) fail('That notice is already gone.')
      if (tm && notice!.byId !== actor.id) fail('You can remove only your own notices.')
      return done({ ...data, announcements: data.announcements.filter((n) => n.id !== action.id) }, `Removed the notice "${notice!.title}"`)
    }
    case 'person.create': {
      const p = { ...checkPerson(data, action.person, true), active: true }
      return done({ ...data, people: [...data.people, p] }, `Added ${p.name} (${p.id}) as ${ROLE_NAMES[p.role].toLowerCase()}`, [], { create: p.id })
    }
    case 'person.update': {
      const old = data.people.find((p) => p.id === action.person.id)
      if (!old) fail('That person no longer exists.')
      const p = { ...checkPerson(data, action.person, false), active: Boolean(action.person.active) }
      const others = activeManagers(data.people.filter((x) => x.id !== p.id))
      if ((!p.active || p.role !== 'om') && old!.role === 'om' && !others.length) fail('Keep at least one active operations manager.')
      if (p.id === actor.id && (!p.active || p.role !== 'om')) fail('You cannot remove your own admin access.')
      const signOut = !p.active || p.role !== old!.role ? p.id : undefined
      const changed = [
        p.name !== old!.name && 'name',
        p.role !== old!.role && `role to ${ROLE_NAMES[p.role].toLowerCase()}`,
        p.teamId !== old!.teamId && `team to ${data.teams.find((t) => t.id === p.teamId)?.name ?? 'none'}`,
        p.sheetId !== old!.sheetId && 'sheet link',
        p.active !== old!.active && (p.active ? 'reactivated' : 'deactivated'),
      ].filter(Boolean)
      if (!changed.length) fail('Nothing changed.')
      let next = { ...data, people: data.people.map((x) => (x.id === p.id ? p : x)) }
      // A new sheet starts clean, so old numbers never mix with someone else's.
      if (p.sheetId !== old!.sheetId) next = { ...next, sync: { ...next.sync, sheets: { ...next.sync.sheets, [p.id]: { at: null, modified: null, problems: [] } } } }
      return done(next, `Updated ${p.name} (${p.id}): ${changed.join(', ')}`, [], { signOut })
    }
    case 'person.reset': {
      const p = data.people.find((x) => x.id === action.id)
      if (!p) fail('That person no longer exists.')
      return done(data, `Reset the password for ${p!.name} (${p!.id})`, [], { reset: p!.id })
    }
    case 'team.save': {
      const name = text(action.team.name, 'Team name', 2, 40)
      const manager = action.team.managerId ? data.people.find((p) => p.id === action.team.managerId && p.role === 'tm') : null
      if (action.team.managerId && !manager) fail('The manager must be a team manager.')
      const exists = data.teams.some((t) => t.id === action.team.id)
      if (data.teams.some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== action.team.id)) fail(`There is already a team called ${name}.`)
      const team = { id: exists ? action.team.id : ctx.id(), name, managerId: manager?.id ?? null }
      let people = data.people
      if (manager) people = people.map((p) => (p.id === manager.id ? { ...p, teamId: team.id } : p))
      return done({ ...data, people, teams: exists ? data.teams.map((t) => (t.id === team.id ? team : t)) : [...data.teams, team] }, `${exists ? 'Updated' : 'Created'} the team ${name}`)
    }
    case 'team.delete': {
      const team = data.teams.find((t) => t.id === action.id)
      if (!team) fail('That team is already gone.')
      const members = data.people.filter((p) => p.teamId === action.id && p.role === 'dealer').length
      if (members) fail(`Move the ${members} dealers in ${team!.name} to another team first.`)
      return done(
        { ...data, teams: data.teams.filter((t) => t.id !== action.id), people: data.people.map((p) => (p.teamId === action.id ? { ...p, teamId: null } : p)) },
        `Deleted the team ${team!.name}`,
      )
    }
  }
}
