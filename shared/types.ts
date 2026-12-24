export type MetricKey = 'hours' | 'bjPod' | 'bacPod' | 'wheel' | 'evaluation' | 'mistakes'
export type Role = 'dealer' | 'pitboss'

/** One line of the scoring rules. Direction is implied: for mistakes, `full` is lower than `zero`. */
export interface Rule {
  key: MetricKey
  weight: number
  /** Value that earns no points. */
  zero: number
  /** Value that earns all the points. */
  full: number
}

export interface Level {
  level: number
  bonus: string
  /** Final score needed for this level. */
  minScore: number
}

export interface Dealer {
  id: string
  name: string
  level: number | null
  stats: Record<MetricKey, number | null>
}

export interface Mistake {
  dealerId: string
  date: string
  game: string
  type: string
  comment: string
}

export interface LiveEvent {
  id: string
  dealerId: string
  name: string
  at: number
  kind: MetricKey | 'level'
  text: string
  tone: 'good' | 'bad' | 'neutral'
}

/** Everything the sheet says, cleaned up. */
export interface Snapshot {
  period: string
  dealers: Dealer[]
  mistakes: Mistake[]
  rules: Rule[]
  levels: Level[]
  /** Cells the portal could not read, in words a pit boss can act on. */
  problems: string[]
}

export interface MetricScore {
  key: MetricKey
  value: number | null
  zero: number
  full: number
  points: number
  /** Points available, after sharing out the weight of any metric with no value. */
  max: number
}

export interface Scored {
  dealer: Dealer
  score: number
  rank: number
  metrics: MetricScore[]
}

export interface BoardRow {
  key: string
  name: string
  level: number | null
  score: number
  rank: number
  /** Places gained (+) or lost (-) since the start of the day. */
  move: number
  isMe: boolean
}

export interface DealerDetail {
  key: string
  name: string
  level: number | null
  score: number
  rank: number
  metrics: MetricScore[]
  mistakes: Omit<Mistake, 'dealerId'>[]
}

interface BaseView {
  period: string
  updatedAt: number
  sample: boolean
  board: BoardRow[]
  rules: Rule[]
  levels: Level[]
}

export interface DealerView extends BaseView {
  role: 'dealer'
  me: DealerDetail
  events: Omit<LiveEvent, 'dealerId'>[]
}

export interface PitView extends BaseView {
  role: 'pitboss'
  name: string
  dealers: DealerDetail[]
  events: Omit<LiveEvent, 'dealerId'>[]
  problems: string[]
}

export type View = DealerView | PitView
