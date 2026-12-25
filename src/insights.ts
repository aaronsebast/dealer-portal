import type { Board, BoardRow } from '../shared/types.ts'

/** A dealer's own row: from the top 10 if they are in it, otherwise their own place. */
export const rowFor = (board: Board | undefined, id: string): BoardRow | null =>
  board ? (board.mine?.id === id ? board.mine : (board.rows.find((r) => r.id === id) ?? null)) : null
