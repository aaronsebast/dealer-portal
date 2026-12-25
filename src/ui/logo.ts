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

/** Takes the logo's own background colour and gives it to everything drawn around the logo, so no edge shows. */
export async function matchLogo(src: string | null) {
  const root = document.documentElement.style
  if (!src) return
  try {
    const img = await load(src)
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1)
    const [r, gr, b, a] = g.getImageData(0, 0, 1, 1).data
    if (a! < 200) return
    const light = (r! * 299 + gr! * 587 + b! * 114) / 1000 > 140
    root.setProperty('--logo-bg', `rgb(${r} ${gr} ${b})`)
    root.setProperty('--logo-ink', light ? '#3d2c5a' : '#cfc9d8')
  } catch {
    // The default black plate stays.
  }
}
