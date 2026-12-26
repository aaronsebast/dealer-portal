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

/**
 * One month of results. `mistakes` is every mistake recorded. `totalMistakes` is what is left
 * after lucky points: every block of lucky points clears one mistake. The portal works that out.
 */
export type MonthResult = { month: MonthKey } & Record<ResultKey, number | null>

export interface EvalItem {
  name: string
  ok: boolean | null
  /** What the team manager wrote beside the tick. */
  note: string
  /** The Remarks column, such as WARNING. */
  remark?: string
  /** Marked red in the sheet, or a warning. */
  flag?: boolean
}

export interface EvalSection {
  name: string
  /** Share of the evaluation, in percent. */
  weight: number | null
  items: EvalItem[]
}

export interface EvalImage {
  hidden?: boolean
  src: string
  caption: string
}

/** One monthly evaluation tab, such as "December 2026". */
export interface Evaluation {
  month: MonthKey
  score: number | null
  sections: EvalSection[]
  comment: string
  details: { label: string; value: string }[]
  /** When the shift was evaluated: YYYY-MM-DD, and HH:MM when the sheet has a time. */
  date?: string | null
  time?: string | null
  table?: string | null
  /** More evaluations in the same tab, newest first. */
  others?: Evaluation[]
  /** Photos the team manager put in the tab. Often none. */
  images: EvalImage[]
  /** Set when an operations manager changed it by hand. */
  edited?: boolean
  /** Set for managers when the dealer cannot see it. */
  hidden?: boolean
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
  /** Which column of the Results tab holds every mistake, before lucky points. */
  mistakesColumn?: 'mistakes' | 'totalMistakes'
  /** The Google Sheet with the Lucky points tab. Only operations managers receive it. */
  luckySheetId?: string | null
}

/** Parts of a dealer's portal an operations manager can switch off, for everyone or for one dealer. */
export type PageKey = 'ranking' | 'topStats' | 'evaluations' | 'lucky'
export interface Access {
  all: PageKey[]
  people: Record<string, PageKey[]>
}

/** Changes an operations manager made to an evaluation, laid over what the sheet says. */
export interface EvalEdit {
  score?: number | null
  comment?: string
  /** "section|item" → met or not met. */
  items?: Record<string, boolean>
  /** Addresses of photos the dealer does not see. */
  hiddenPhotos?: string[]
  /** The dealer does not see this evaluation at all. */
  hidden?: boolean
}

/** What the background reader is doing. */
export interface ReaderStatus {
  mode: 'google' | 'script' | 'demo'
  /** The address each sheet is shared with, as Viewer. */
  email: string | null
  /** Seconds between looks. */
  every: number
  lastLook: number | null
  /** Sheets still waiting to be read in this look. */
  reading: number
  /** Sheets shared with the reader. */
  seen: number
  error: string | null
  /** When the sheet that has waited longest was last read from top to bottom. */
  oldest?: number | null
}

/** What the portal finds in a sheet before anything is saved. */
export interface FoundSheet {
  sheetId: string
  title: string
  gpId: string | null
  name: string | null
  months: MonthKey[]
  latest: MonthResult | null
  evaluations: { month: MonthKey; score: number | null }[]
  problems: string[]
  /** The dealer with the same GP ID, when there is one. */
  match: string | null
  linkedTo: string | null
}

export interface Announcement {
  id: string
  title: string
  body: string
  at: number
  by: string
  byId: string
  /** 'all', a team ID, or 'people' for the listed IDs only. */
  audience: string
  people: string[]
  priority: 'urgent' | 'normal'
  pinned: boolean
  /** Person ID to when they marked it as read. */
  readBy: Record<string, number>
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
  /** English fallback; the screen builds its own words from the fields below. */
  text: string
  tone: 'good' | 'bad' | 'neutral'
  kind: 'stat' | 'lucky' | 'notice' | 'rules'
  metric?: ResultKey
  from?: number | null
  to?: number | null
  points?: number
  reason?: string
  title?: string
  noticeId?: string
}

export interface SheetStatus {
  /** When the sheet was last read. */
  at: number | null
  /** Drive's "last modified" time, so unchanged sheets are skipped. */
  modified: number | null
  problems: string[]
  /** How much was read: tabs and filled cells. */
  tabs?: number
  cells?: number
  /** Targets written above the columns of the Results tab. */
  targets?: Partial<Record<TargetKey, number>>
}

/** A dealer's Google Sheet as the portal last read it, ready to show as a grid. */
export interface MirrorTab {
  name: string
  hidden: boolean
  /** Text, or true/false for a tick box. */
  rows: (string | boolean)[][]
  /** Column letters and row numbers as in the sheet, so gaps show where something is hidden. */
  cols: string[]
  nums: number[]
  /** [row, column, rows, columns] */
  merges: [number, number, number, number][]
  /** "row,column" of cells marked red. */
  red: string[]
}
export interface Mirror {
  dealerId: string
  name: string
  at: number
  tabs: MirrorTab[]
}

export type AgentId = 'bjPod' | 'baPod' | 'wheel' | 'lucky' | 'finalScore' | 'evaluation' | 'lsk'

export interface AgentStatus {
  id: AgentId
  lastRun: number | null
  /** Values looked at in the last run. */
  checked: number
  /** Values that changed in the last run. */
  changed: number
  /** Problems found in the last run. */
  issues: number
  state: 'ok' | 'warn' | 'error' | 'idle'
  note: string
}

/** A message from the LSK supervisor to operations managers. */
export interface Alert {
  id: string
  /** Same key means the same problem; repeats update the alert instead of adding new ones. */
  key: string
  at: number
  first: number
  count: number
  severity: 'info' | 'warn' | 'error'
  agent: AgentId
  text: string
  dealerId: string | null
  resolved: boolean
}

export type Overrides = Record<string, Record<MonthKey, Partial<Record<ResultKey, number | null>>>>

/** One value per dealer per day, so managers can see weekly change. */
export type DaySnapshot = Record<string, Partial<Record<ResultKey | 'lucky', number | null>>>

export interface Data {
  people: Person[]
  teams: Team[]
  /** What the sheets say. Admin edits live in `overrides` and are laid on top. */
  results: Record<string, MonthResult[]>
  evaluations: Record<string, Evaluation[]>
  lucky: LuckyEntry[]
  overrides: Overrides
  evalEdits: Record<string, Record<MonthKey, EvalEdit>>
  access: Access
  settings: Settings
  announcements: Announcement[]
  audit: AuditEntry[]
  feed: FeedEvent[]
  sync: { lastAt: number | null; sheets: Record<string, SheetStatus>; problems: string[]; luckyModified?: number | null }
  agents: Record<AgentId, AgentStatus>
  alerts: Alert[]
  history: Record<string, DaySnapshot>
  /** Kept for older data files. The logo itself is built into the portal and cannot be changed. */
  brand: { logo: string | null }
  sample: boolean
  /** Every number comes from the sheets and nobody can type one in. Editing stays built in for later. */
  readOnly?: boolean
  updatedAt: number
}

// What each role receives. The server builds these, so nothing else ever leaves it.

export interface Profile {
  person: Person
  teamName: string | null
  /** With admin edits and lucky points already applied. */
  results: MonthResult[]
  evaluations: Evaluation[]
  lucky: LuckyEntry[]
  /** Which values an admin changed by hand: month → keys. */
  edited: Record<MonthKey, ResultKey[]>
}

/** What everyone may see about a top 10 dealer. */
export interface PublicStats {
  finalScore: number | null
  bjPod: number | null
  baPod: number | null
  wheel: number | null
  mistakes: number | null
  totalMistakes: number | null
}

export interface BoardRow {
  id: string
  name: string
  teamName: string | null
  rank: number
  stats: PublicStats
  /** Final score per month, oldest first. */
  trend: (number | null)[]
}

export interface Board {
  rows: BoardRow[]
  /** The signed-in dealer's own row, even outside the top 10. */
  mine: BoardRow | null
  ranked: number
  topAverage: Partial<PublicStats>
  companyAverage: Partial<PublicStats>
}

export interface AccountInfo {
  mustChange: boolean
  lastLogin: number | null
}

interface BaseView {
  me: Person
  teamName: string | null
  mustChange: boolean
  /** Newest first. Dealers see the last three months. */
  months: MonthKey[]
  settings: Settings
  teams: Team[]
  boards: Record<MonthKey, Board>
  announcements: Announcement[]
  feed: FeedEvent[]
  /** Parts switched off. For managers this is always empty. */
  hidden: PageKey[]
  syncedAt: number | null
  updatedAt: number
  brandLogo: string | null
  sample: boolean
  readOnly: boolean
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
  agents?: Data['agents']
  alerts?: Alert[]
  history?: Data['history']
  access?: Access
  reader?: ReaderStatus
}

export type View = DealerView | StaffView

/** Sent while a temporary password is still in use. Nothing else is shared until it is changed. */
export interface LockedView {
  role: Role
  me: Person
  mustChange: true
}
