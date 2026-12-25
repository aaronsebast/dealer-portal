/** Studio time. It follows the server's clock, so a phone that is set wrong still shows the right time. */
let offset = 0
let zone = 'Europe/Riga'

export function setServerClock(serverNow: number, timeZone?: string) {
  offset = serverNow - Date.now()
  if (timeZone) zone = timeZone
}
export const studioNow = () => Date.now() + offset
export const studioCity = () => zone.split('/').pop()!.replace(/_/g, ' ')
export const studioZone = () => zone

let cached = { bucket: -1, zone: '', shift: 0 }
/** The studio's wall clock as a UTC date, so its parts can be read with getUTC… cheaply on every frame. */
export function wallClock(at: number): Date {
  const bucket = Math.floor(at / 900_000)
  if (cached.bucket !== bucket || cached.zone !== zone) {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-GB', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, Number(x.value)]),
    ) as Record<string, number>
    cached = { bucket, zone, shift: Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at / 1000) * 1000 }
  }
  return new Date(at + cached.shift)
}

const two = (n: number) => String(n).padStart(2, '0')
export function clockParts(at: number) {
  const d = wallClock(at)
  return { time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`, ms: String(d.getUTCMilliseconds()).padStart(3, '0') }
}

/** How far the studio's month has run, and what is left of it. */
export function monthLeft(at: number) {
  const d = wallClock(at)
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  const left = end - d.getTime()
  return { key: `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}`, share: (d.getTime() - start) / (end - start), days: Math.floor(left / 86_400_000), hours: Math.floor(left / 3_600_000) % 24, minutes: Math.floor(left / 60_000) % 60 }
}
