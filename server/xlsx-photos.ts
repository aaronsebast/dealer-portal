import { posix } from 'node:path'
import { inflateRawSync } from 'node:zlib'

export interface Photo {
  tab: string
  cell: string
  mime: string
  data: string
  caption: string
}

const MAX_ENTRY = 20_000_000

/** Reads the files inside a zip through its central directory. */
export function unzip(buf: Buffer): (name: string) => Buffer | null {
  const files = new Map<string, { method: number; size: number; full: number; at: number }>()
  let end = buf.length - 22
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--
  if (end < 0) throw new Error('Not a zip file')
  let p = buf.readUInt32LE(end + 16)
  for (let i = buf.readUInt16LE(end + 10); i > 0 && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; i--) {
    const nameLen = buf.readUInt16LE(p + 28)
    files.set(buf.toString('utf8', p + 46, p + 46 + nameLen), {
      method: buf.readUInt16LE(p + 10),
      size: buf.readUInt32LE(p + 20),
      full: buf.readUInt32LE(p + 24),
      at: buf.readUInt32LE(p + 42),
    })
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32)
  }
  return (name) => {
    const f = files.get(name)
    if (!f || f.full > MAX_ENTRY) return null
    const start = f.at + 30 + buf.readUInt16LE(f.at + 26) + buf.readUInt16LE(f.at + 28)
    const raw = buf.subarray(start, start + f.size)
    return f.method === 0 ? raw : f.method === 8 ? inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : null
  }
}

const unescape = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' })[e] ?? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))))
const attr = (tag: string, name: string) => {
  const m = new RegExp(`(?:^|[\\s])${name}="([^"]*)"`).exec(tag)
  return m ? unescape(m[1]!) : null
}
const column = (n: number): string => (n < 26 ? '' : column(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26))

function mimeOf(b: Buffer): string | null {
  if (b.subarray(0, 4).toString('hex') === '89504e47') return 'image/png'
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return 'image/jpeg'
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif'
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp'
  return null
}

/**
 * Photos inside an exported workbook, with the tab and cell each one sits in.
 * Finds both kinds: photos floating over the cells and photos placed in a cell.
 */
export function photosFrom(xlsx: Buffer, wanted: (tab: string) => boolean): { photos: Photo[]; skipped: Record<string, number> } {
  const file = unzip(xlsx)
  const text = (name: string) => file(name)?.toString('utf8') ?? ''
  /** A part's links to other parts: id → full path inside the zip. */
  const links = (part: string) => {
    const xml = text(posix.join(posix.dirname(part), '_rels', `${posix.basename(part)}.rels`))
    const out = new Map<string, { path: string; type: string }>()
    for (const [tag] of xml.matchAll(/<Relationship\s[^>]*>/g)) {
      const target = attr(tag, 'Target')
      const id = attr(tag, 'Id')
      if (!target || !id || attr(tag, 'TargetMode') === 'External') continue
      out.set(id, { path: target.startsWith('/') ? target.slice(1) : posix.join(posix.dirname(part), target), type: attr(tag, 'Type') ?? '' })
    }
    return out
  }

  const photos: Photo[] = []
  const skipped: Record<string, number> = {}
  const add = (tab: string, cell: string, path: string | undefined, caption: string) => {
    const bytes = path ? file(path) : null
    const mime = bytes && bytes.length <= 4_000_000 ? mimeOf(bytes) : null
    if (bytes && mime) photos.push({ tab, cell, mime, data: bytes.toString('base64'), caption })
    else skipped[tab] = (skipped[tab] ?? 0) + 1
  }

  // Photos placed in a cell go cell → value metadata → rich value → picture.
  const richLinks = links('xl/richData/richValueRel.xml')
  const richRels = [...text('xl/richData/richValueRel.xml').matchAll(/<(?:\w+:)?rel\s[^>]*>/g)].map(([tag]) => richLinks.get(attr(tag, 'r:id') ?? '')?.path)
  const structures = [...text('xl/richData/rdrichvaluestructure.xml').matchAll(/<s\s[^>]*>([\s\S]*?)<\/s>/g)].map(([, body]) => [...body!.matchAll(/<k\s[^>]*>/g)].map(([k]) => attr(k, 'n') ?? ''))
  const richValues = [...text('xl/richData/rdrichvalue.xml').matchAll(/<rv(?:\s[^>]*)?>([\s\S]*?)<\/rv>/g)].map(([tag, body]) => {
    const keys = structures[Number(attr(tag.slice(0, tag.indexOf('>') + 1), 's') ?? 0)] ?? []
    const vals = [...body!.matchAll(/<v>([^<]*)<\/v>/g)].map((v) => v[1]!)
    const at = keys.indexOf('_rvRel:LocalImageIdentifier')
    return at < 0 ? undefined : richRels[Number(vals[at])]
  })
  const meta = text('xl/metadata.xml')
  const future = [...(/<futureMetadata[^>]*name="XLRICHVALUE"[\s\S]*?<\/futureMetadata>/.exec(meta)?.[0] ?? '').matchAll(/<(?:\w+:)?rvb\s[^>]*>/g)].map(([tag]) => Number(attr(tag, 'i')))
  const valueMeta = [...(/<valueMetadata[\s\S]*?<\/valueMetadata>/.exec(meta)?.[0] ?? '').matchAll(/<rc\s[^>]*>/g)].map(([tag]) => richValues[future[Number(attr(tag, 'v'))] ?? -1])

  const bookLinks = links('xl/workbook.xml')
  for (const [tag] of text('xl/workbook.xml').matchAll(/<sheet\s[^>]*>/g)) {
    const tab = attr(tag, 'name')?.trim() ?? ''
    const part = bookLinks.get(attr(tag, 'r:id') ?? '')?.path
    if (!part || !wanted(tab)) continue
    for (const [cell] of text(part).matchAll(/<c\s[^>]*\bvm="\d+"[^>]*>/g)) {
      const path = valueMeta[Number(attr(cell, 'vm')) - 1]
      if (path) add(tab, attr(cell, 'r') ?? '', path, '')
    }
    for (const drawing of links(part).values()) {
      if (!drawing.type.endsWith('/drawing')) continue
      const pictures = links(drawing.path)
      for (const [anchor] of text(drawing.path).matchAll(/<(?:\w+:)?(twoCellAnchor|oneCellAnchor|absoluteAnchor)[\s>][\s\S]*?<\/(?:\w+:)?\1>/g)) {
        const id = /<(?:\w+:)?blip\s[^>]*?\br:embed="([^"]+)"/.exec(anchor)?.[1]
        if (!id) continue // a chart or a shape, not a photo
        const from = /<(?:\w+:)?from>([\s\S]*?)<\/(?:\w+:)?from>/.exec(anchor)?.[1] ?? ''
        const n = (k: string) => Number(new RegExp(`<(?:\\w+:)?${k}>(\\d+)<`).exec(from)?.[1] ?? 0)
        const name = /<(?:\w+:)?cNvPr\s[^>]*>/.exec(anchor)?.[0] ?? ''
        add(tab, `${column(n('col'))}${n('row') + 1}`, pictures.get(id)?.path, attr(name, 'descr') ?? '')
      }
    }
  }
  return { photos, skipped }
}
