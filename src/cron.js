/**
 * @typedef {{ minute: Set<number>, hour: Set<number>, day: Set<number>, month: Set<number>, weekday: Set<number>, dayFree: boolean, weekdayFree: boolean, lastDay: boolean, text: string }} Schedule
 */

const NAMES = { month: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], weekday: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] }
/** @type {Record<string, string>} */
const SHORT = { '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *', '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *' }

/** @param {string} text @returns {Schedule} */
export function parseCron(text) {
  const parts = (SHORT[text.trim().toLowerCase()] ?? text.trim()).split(/\s+/)
  if (parts.length !== 5) throw new Error(`"${text}" has ${parts.length} part${parts.length === 1 ? '' : 's'}, and a schedule has 5`)
  const [minute, hour, day, month, weekday] = parts
  const lastDay = day.toUpperCase() === 'L' || day === '$'
  const week = field(weekday, 0, 7, NAMES.weekday)
  if (week.delete(7)) week.add(0)
  return {
    minute: field(minute, 0, 59), hour: field(hour, 0, 23), day: lastDay ? new Set() : field(day, 1, 31), month: field(month, 1, 12, NAMES.month, 1), weekday: week,
    dayFree: /^(\*|\?)/.test(day), weekdayFree: /^(\*|\?)/.test(weekday), lastDay, text: parts.join(' '),
  }
}

/** @param {string} text @param {number} low @param {number} high @param {string[]} [names] @param {number} [first] */
function field(text, low, high, names, first = 0) {
  /** @type {Set<number>} */
  const out = new Set()
  const value = (/** @type {string} */ s) => {
    const n = /^\d+$/.test(s) ? Number(s) : names ? names.indexOf(s.toLowerCase().slice(0, 3)) + first : NaN
    if (!(n >= low && n <= high) || (names && !/^\d+$/.test(s) && !names.includes(s.toLowerCase().slice(0, 3)))) throw new Error(`"${s}" is not between ${low} and ${high}`)
    return n
  }
  for (const part of text.split(',')) {
    const m = /^(\*|\?|[\w]+)(?:-(\w+))?(?:\/(\d+))?$/.exec(part)
    if (!m) throw new Error(`I can't read "${part}"`)
    const step = m[3] === undefined ? 1 : Number(m[3])
    if (!step) throw new Error('A step of 0 never ends')
    const from = m[1] === '*' || m[1] === '?' ? low : value(m[1])
    const to = m[2] !== undefined ? value(m[2]) : m[1] === '*' || m[1] === '?' || m[3] !== undefined ? high : from
    if (from > to) throw new Error(`${part} runs backwards`)
    for (let n = from; n <= to; n += step) out.add(n)
  }
  return out
}

/** Like cron: when both days are filled in, either one is enough. @param {Schedule} s @param {number} year @param {number} month @param {number} day */
function dayMatches(s, year, month, day) {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  const last = s.lastDay && day === new Date(Date.UTC(year, month, 0)).getUTCDate()
  const byDay = last || s.day.has(day)
  const byWeek = s.weekday.has(weekday)
  if (s.dayFree || s.weekdayFree) return (s.dayFree || byDay) && byWeek
  return byDay || byWeek
}

/**
 * The next moments a schedule fires, read in the time zone that it runs in.
 * @param {Schedule} s @param {{ zone?: string, after?: Date, count?: number }} [options] @returns {Date[]}
 */
export function nextRuns(s, { zone = 'UTC', after = new Date(), count = 5 } = {}) {
  /** @type {Date[]} */
  const out = []
  const start = partsIn(after, zone)
  const day = new Date(Date.UTC(start.year, start.month - 1, start.day))
  for (let i = 0; i < 366 * 9 && out.length < count; i++, day.setUTCDate(day.getUTCDate() + 1)) {
    const [y, m, d] = [day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate()]
    if (!s.month.has(m) || !dayMatches(s, y, m, d)) continue
    for (const hour of s.hour) for (const minute of s.minute) {
      const at = instant(y, m, d, hour, minute, zone)
      if (at && at > after && out.length < count) out.push(at)
    }
  }
  return out
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const formats = new Map()
/** The clock on the wall in a time zone. @param {Date} date @param {string} zone */
export function partsIn(date, zone) {
  let f = formats.get(zone)
  if (!f) formats.set(zone, (f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })))
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, Number(x.value)]))
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute }
}

/** The moment a clock in this zone shows this time, or null for the hour that is skipped in spring. @param {number} y @param {number} m @param {number} d @param {number} h @param {number} min @param {string} zone */
function instant(y, m, d, h, min, zone) {
  const wanted = Date.UTC(y, m - 1, d, h, min)
  for (const guess of [wanted, wanted - 864e5, wanted + 864e5]) {
    const p = partsIn(new Date(guess), zone)
    const at = new Date(wanted - (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - guess))
    const q = partsIn(at, zone)
    if (q.hour === h && q.minute === min && q.day === d) return at
  }
  return null
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** In words, when it's simple enough to put in words. @param {Schedule} s @returns {string} */
export function describe(s) {
  const [minute, hour, day, month, weekday] = s.text.split(' ')
  const every = /^\*\/(\d+)$/
  const clock = [...s.hour].length <= 3 && s.minute.size === 1 ? [...s.hour].map((h) => `${String(h).padStart(2, '0')}:${String([...s.minute][0]).padStart(2, '0')}`).join(', ') : null
  const when = minute === '*' && hour === '*' ? 'every minute'
    : every.test(minute) && hour === '*' ? `every ${every.exec(minute)?.[1]} minutes`
      : s.minute.size === 1 && hour === '*' ? (minute === '0' ? 'every hour' : `every hour, ${minute} minutes past`)
        : s.minute.size === 1 && every.test(hour) ? `every ${every.exec(hour)?.[1]} hours`
          : clock ? `at ${clock}`
            : minute === '*' && s.hour.size === 1 ? `every minute from ${String([...s.hour][0]).padStart(2, '0')}:00 to ${String([...s.hour][0]).padStart(2, '0')}:59` : `at ${minute} past hour ${hour}`
  const days = weekday === '1-5' ? 'Monday to Friday' : s.weekdayFree ? '' : [...s.weekday].sort().map((d) => DAYS[d]).join(', ')
  const dates = s.lastDay ? 'the last day of the month' : s.dayFree ? '' : every.test(day) ? `every ${every.exec(day)?.[1]} days, starting over each month` : `day ${day} of the month`
  const months = month === '*' ? '' : [...s.month].map((m) => NAMES.month[m - 1]).map((n) => n[0].toUpperCase() + n.slice(1)).join(', ')
  return [when, days && dates ? `on ${dates} and on every ${days}` : days || dates ? `on ${days || dates}` : clock ? 'every day' : '', months && `in ${months}`].filter(Boolean).join(' ')
}
