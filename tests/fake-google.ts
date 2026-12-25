import assert from 'node:assert/strict'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import type { RawTab } from '../shared/sheet.ts'
import { zip } from './zip.ts'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
export const KEY = { client_email: 'reader@portal.iam.gserviceaccount.com', private_key: privateKey }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

/** A Google that lives in memory: sheets, when they changed, and every request it received. */
export function fakeGoogle() {
  const sheets = new Map<string, { name: string; modified: number; tabs: Record<string, RawTab>; photos?: boolean }>()
  const calls: { method: string; url: URL }[] = []
  const state = { busy: 0, down: false }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const cell = (v: unknown, d: string) => {
    if (v === '' && d === '') return {}
    const value = typeof v === 'number' ? { numberValue: v } : typeof v === 'boolean' ? { boolValue: v } : { stringValue: String(v) }
    return { effectiveValue: value, formattedValue: d }
  }
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    calls.push({ method: init.method ?? 'GET', url })
    if (state.down) return json({ error: { message: 'Backend error' } }, 503)
    if (url.host === 'oauth2.googleapis.com') {
      const [head, claims, sig] = String((init.body as URLSearchParams).get('assertion')).split('.')
      assert.ok(createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(publicKey, sig!, 'base64url'), 'signed with the account key')
      const c = JSON.parse(Buffer.from(claims!, 'base64url').toString()) as { scope: string }
      assert.equal(c.scope, 'https://www.googleapis.com/auth/drive.readonly', 'asks for read-only access and nothing more')
      return json({ access_token: 'tok', expires_in: 3600 })
    }
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer tok')
    if (state.busy > 0) {
      state.busy--
      return json({ error: { message: 'Quota exceeded' } }, 429)
    }
    const drive = /^\/drive\/v3\/files(?:\/([^/]+))?(\/export)?$/.exec(url.pathname)
    if (drive && !drive[1]) return json({ files: [...sheets].map(([id, s]) => ({ id, name: s.name, modifiedTime: new Date(s.modified).toISOString() })) })
    const id = decodeURIComponent(drive?.[1] ?? url.pathname.split('/').at(-1)!)
    const s = sheets.get(id)
    if (!s) return json({ error: { message: 'File not found' } }, 404)
    if (drive?.[2]) return new Response(new Uint8Array(s.photos ? workbook() : workbook(false)))
    if (drive) return json({ id, name: s.name, modifiedTime: new Date(s.modified).toISOString() })
    return json({ sheets: Object.entries(s.tabs).map(([title, t]) => ({ properties: { title, ...(t.hidden ? { hidden: true } : {}) }, data: [{ rowData: t.values.map((r, y) => ({ values: r.map((v, x) => cell(v, t.display[y]![x]!)) })) }] })) })
  }) as typeof globalThis.fetch
  return { sheets, calls, state, fetch, reads: () => calls.filter((c) => c.url.host === 'sheets.googleapis.com').length }
}

/** A workbook the way Google exports it: one photo floating over December, one inside a cell, one on another tab. */
export function workbook(photos = true): Buffer {
  const rel = (items: [string, string, string][]) => `<Relationships>${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`).join('')}</Relationships>`
  const anchor = (id: string, col: number, row: number, descr: string) =>
    `<xdr:oneCellAnchor><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row></xdr:from><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="image.png" descr="${descr}"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${id}"/></xdr:blipFill></xdr:pic></xdr:oneCellAnchor>`
  return zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Results" sheetId="1" r:id="rId1"/><sheet name="December 2026" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rel([['rId1', 'worksheet', 'worksheets/sheet1.xml'], ['rId2', 'worksheet', 'worksheets/sheet2.xml']]),
    'xl/worksheets/sheet1.xml': '<worksheet><drawing r:id="rId1"/></worksheet>',
    'xl/worksheets/_rels/sheet1.xml.rels': rel([['rId1', 'drawing', '../drawings/drawing1.xml']]),
    'xl/drawings/drawing1.xml': `<xdr:wsDr>${anchor('rId1', 0, 0, 'team logo')}</xdr:wsDr>`,
    'xl/drawings/_rels/drawing1.xml.rels': rel([['rId1', 'image', '../media/image1.png']]),
    'xl/worksheets/sheet2.xml': `<worksheet><sheetData><row r="9"><c r="E9" t="e"${photos ? ' vm="1"' : ''}><v>#VALUE!</v></c></row></sheetData><drawing r:id="rId1"/></worksheet>`,
    'xl/worksheets/_rels/sheet2.xml.rels': rel([['rId1', 'drawing', '../drawings/drawing2.xml']]),
    'xl/drawings/drawing2.xml': `<xdr:wsDr>${photos ? anchor('rId1', 6, 11, 'Card &amp; box') : ''}</xdr:wsDr>`,
    'xl/drawings/_rels/drawing2.xml.rels': rel([['rId1', 'image', '../media/image1.png']]),
    'xl/media/image1.png': PNG,
    'xl/metadata.xml': '<metadata><futureMetadata name="XLRICHVALUE" count="1"><bk><extLst><ext><xlrd:rvb i="0"/></ext></extLst></bk></futureMetadata><valueMetadata count="1"><bk><rc t="1" v="0"/></bk></valueMetadata></metadata>',
    'xl/richData/rdrichvaluestructure.xml': '<rvStructures><s t="_localImage"><k n="_rvRel:LocalImageIdentifier" t="i"/><k n="CalcOrigin" t="i"/></s></rvStructures>',
    'xl/richData/rdrichvalue.xml': '<rvData count="1"><rv s="0"><v>0</v><v>5</v></rv></rvData>',
    'xl/richData/richValueRel.xml': '<richValueRels><rel r:id="rId1"/></richValueRels>',
    'xl/richData/_rels/richValueRel.xml.rels': rel([['rId1', 'image', '../media/image1.png']]),
  })
}
