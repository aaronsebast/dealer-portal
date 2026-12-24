export type Role = 'dealer' | 'tm' | 'om'

/** Year and month, like 2026-12. */
export type MonthKey = string

export interface Person {
  /** Login ID, like GP-27. */
  id: string
  name: string
  role: Role
  teamId: string | null
  /** Google Sheet ID of this dealer's own sheet. */
  sheetId: string | null
  active: boolean
}

export interface Team {
  id: string
  name: string
  managerId: string | null
}

export type ResultKey = 'finalScore' | 'bjPod' | 'baPod' | 'wheel' | 'evaluation' | 'hours' | 'mistakes' | 'totalMistakes'

/** One row of the Results tab. Wheel accuracy is a fraction (0.853), as in the sheet. */
export type MonthResult = { month: MonthKey } & Record<ResultKey, number | null>

export interface EvalItem {
  name: string
  ok: boolean | null
  note: string
}

export interface EvalSection {
  name: string
  /** Share of the evaluation, in percent. */
  weight: number | null
  items: EvalItem[]
}

/** One monthly evaluation tab, such as "December 2026". */
export interface Evaluation {
  month: MonthKey
  score: number | null
  sections: EvalSection[]
  comment: string
  details: { label: string; value: string }[]
}

export interface LuckyEntry {
  id: string
  dealerId: string
  /** YYYY-MM-DD */
  date: string
  points: number
  reason: string
  by: string
  source: 'sheet' | 'portal'
}

export type TargetKey = 'bjPod' | 'baPod' | 'wheel'

export interface Target {
  value: number
  better: 'lower' | 'higher'
}

export interface Settings {
  targets: Record<TargetKey, Target>
  /** Lucky points that clear one mistake. */
  luckyPerMistake: number
}

export interface Announcement {
  id: string
  title: string
  body: string
  at: number
  by: string
  byId: string
  /** 'all', or a team ID. */
  audience: string
  pinned: boolean
}

export interface AuditEntry {
  id: string
  at: number
  actor: string
  actorId: string
  text: string
}

export interface FeedEvent {
  id: string
  at: number
  /** The dealer it is about. Null means it is for everyone. */
  dealerId: string | null
  name: string
  text: string
  tone: 'good' | 'bad' | 'neutral'
  kind: 'stat' | 'lucky' | 'notice' | 'rules'
}

export interface SheetStatus {
  /** When the sheet was last read. */
  at: number | null
  /** Drive's "last modified" time, so unchanged sheets are skipped. */
  modified: number | null
  problems: string[]
}

export interface Data {
  people: Person[]
  teams: Team[]
  results: Record<string, MonthResult[]>
  evaluations: Record<string, Evaluation[]>
  lucky: LuckyEntry[]
  settings: Settings
  announcements: Announcement[]
  audit: AuditEntry[]
  feed: FeedEvent[]
  sync: { lastAt: number | null; sheets: Record<string, SheetStatus>; problems: string[] }
  sample: boolean
  updatedAt: number
}

// What each role receives. The server builds these, so nothing else ever leaves it.

export interface Profile {
  person: Person
  teamName: string | null
  results: MonthResult[]
  evaluations: Evaluation[]
  lucky: LuckyEntry[]
}

export interface BoardRow {
  id: string
  name: string
  teamName: string | null
  rank: number
  result: MonthResult
  /** Final score per month, oldest first, matching the view's month list reversed. */
  trend: (number | null)[]
}

export interface Board {
  rows: BoardRow[]
  /** The signed-in dealer's own row, even outside the top 10. */
  mine: BoardRow | null
  ranked: number
  /** Averages for the month, used for context lines. */
  topAverage: Partial<Record<ResultKey, number>>
  companyAverage: Partial<Record<ResultKey, number>>
}

export interface AccountInfo {
  mustChange: boolean
  lastLogin: number | null
}

interface BaseView {
  me: Person
  teamName: string | null
  mustChange: boolean
  /** Newest first. */
  months: MonthKey[]
  settings: Settings
  teams: Team[]
  boards: Record<MonthKey, Board>
  announcements: Announcement[]
  feed: FeedEvent[]
  syncedAt: number | null
  updatedAt: number
  sample: boolean
}

export interface DealerView extends BaseView {
  role: 'dealer'
  profile: Profile
}

export interface StaffView extends BaseView {
  role: 'tm' | 'om'
  profiles: Profile[]
  people: Person[]
  /** Operations managers only. */
  accounts?: Record<string, AccountInfo>
  audit?: AuditEntry[]
  sync?: Data['sync']
}

export type View = DealerView | StaffView

/** Sent while a temporary password is still in use. Nothing else is shared until it is changed. */
export interface LockedView {
  role: Role
  me: Person
  mustChange: true
}
