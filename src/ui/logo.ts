import { useEffect, useState } from 'react'

/** Turns the picture someone picks into a clean logo: empty margins cut off, background one even colour. */
export async function prepareLogo(file: File): Promise<string> {
  // Read as a data address: the portal's security rules allow no other kind of picture.
  const img = await load(await dataUrl(file))
  const scale = Math.min(1, 800 / img.naturalWidth)
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, w, h)
  const data = g.getImageData(0, 0, w, h)
  const px = data.data
  const at = (x: number, y: number) => (y * w + x) * 4
  const corners = [at(0, 0), at(w - 1, 0), at(0, h - 1), at(w - 1, h - 1)].map((i) => [px[i]!, px[i + 1]!, px[i + 2]!, px[i + 3]!])
  const clear = corners.every((c) => c[3]! < 16)
  const base = [0, 1, 2].map((k) => Math.round(corners.reduce((s, c) => s + c[k]!, 0) / 4))
  // A photo or a pattern has no single background, so it is left alone.
  const even = clear || corners.every((c) => [0, 1, 2].every((k) => Math.abs(c[k]! - base[k]!) < 26))
  if (!even) return canvas.toDataURL('image/png')
  let [x0, y0, x1, y1] = [w, h, 0, 0]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = at(x, y)
      const empty = clear ? px[i + 3]! < 16 : Math.max(Math.abs(px[i]! - base[0]!), Math.abs(px[i + 1]! - base[1]!), Math.abs(px[i + 2]! - base[2]!)) < 18
      if (empty) {
        if (!clear) [px[i], px[i + 1], px[i + 2]] = [base[0]!, base[1]!, base[2]!]
        continue
      }
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 <= x0 || y1 <= y0) return canvas.toDataURL('image/png')
  g.putImageData(data, 0, 0)
  const pad = 4
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1 + pad * 2
  out.height = y1 - y0 + 1 + pad * 2
  const o = out.getContext('2d')!
  if (!clear) {
    o.fillStyle = `rgb(${base.join(' ')})`
    o.fillRect(0, 0, out.width, out.height)
  }
  o.drawImage(canvas, x0, y0, out.width - pad * 2, out.height - pad * 2, pad, pad, out.width - pad * 2, out.height - pad * 2)
  return out.toDataURL('image/png')
}

function dataUrl(file: File): Promise<string> {
  return new Promise((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => no(r.error)
    r.readAsDataURL(file)
  })
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const img = new Image()
    img.onload = () => ok(img)
    img.onerror = () => no(new Error('Use a PNG, JPG or WebP picture.'))
    img.src = src
  })
}

const cleaned = new Map<string, Promise<{ src: string; dark: boolean }>>()

/**
 * A logo drawn on black would show as a black box on the purple sidebar. This takes the dark
 * background away and keeps the soft edges, so the logo sits on any colour as if made for it.
 */
export function cleanLogo(src: string): Promise<{ src: string; dark: boolean }> {
  const known = cleaned.get(src)
  if (known) return known
  const work = (async () => {
    const img = await load(src)
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const g = c.getContext('2d', { willReadFrequently: true })!
    g.drawImage(img, 0, 0)
    const data = g.getImageData(0, 0, c.width, c.height)
    const px = data.data
    const bg = [px[0]!, px[1]!, px[2]!] as const
    if (px[3]! < 200) return { src, dark: true }
    if ((bg[0] * 299 + bg[1] * 587 + bg[2] * 114) / 1000 > 70) return { src, dark: false }
    for (let i = 0; i < px.length; i += 4) {
      const far = Math.max(px[i]! - bg[0], px[i + 1]! - bg[1], px[i + 2]! - bg[2])
      const a = Math.min(1, Math.max(0, (far - 10) / 80))
      if (a > 0 && a < 1) for (let k = 0; k < 3; k++) px[i + k] = Math.min(255, Math.max(0, (px[i + k]! - bg[k]! * (1 - a)) / a))
      px[i + 3] = Math.round(a * 255)
    }
    g.putImageData(data, 0, 0)
    return { src: c.toDataURL('image/png'), dark: true }
  })().catch(() => ({ src, dark: true }))
  cleaned.set(src, work)
  return work
}

/** The logo ready to draw, or null while it is being prepared. `plate` means it needs its own light background. */
export function useLogo(src: string | null | undefined): { src: string; plate: boolean } | null {
  const [out, setOut] = useState<{ src: string; plate: boolean } | null>(null)
  useEffect(() => {
    let gone = false
    setOut(null)
    if (src) void cleanLogo(src).then((r) => !gone && setOut({ src: r.src, plate: !r.dark }))
    return () => {
      gone = true
    }
  }, [src])
  return out
}
