import { describe, nextRuns, parseCron, partsIn } from './cron.js'
import { findCrons } from './find.js'

export { describe, findCrons, nextRuns, parseCron, partsIn }

/** Things about a schedule that surprise people. @param {import('./cron.js').Schedule} s @param {{ zone: string, runner?: string, now?: Date }} context @returns {string[]} */
export function surprises(s, { zone, runner, now = new Date() }) {
  /** @type {string[]} */
  const out = []
  const [minute, hour, day] = s.text.split(' ')
  if (!nextRuns(s, { zone, after: now, count: 1 }).length) return ['It never runs. That date doesn\'t exist.']
  if (!s.dayFree && !s.weekdayFree) out.push('It runs when either the day of the month or the weekday fits, not only when both do.')
  const step = /^\*\/(\d+)$/.exec(minute)?.[1]
  if (step && 60 % Number(step)) out.push(`Every ${step} minutes starts over each hour, so the last gap is only ${60 - Math.max(...s.minute)} minutes.`)
  const hours = /^\*\/(\d+)$/.exec(hour)?.[1]
  if (hours && 24 % Number(hours)) out.push(`Every ${hours} hours starts over at midnight, so the last gap is only ${24 - Math.max(...s.hour)} hours.`)
  if (minute === '*' && hour !== '*' && s.hour.size < 24) out.push('The * in front means 60 times in that hour. For once, write 0.')
  if (Number(day) > 28) out.push(`Months without a day ${day} are skipped.`)
  if (runner === 'github' && [...s.minute].some((_, i, a) => i && a[i] - a[i - 1] < 5)) out.push('GitHub runs a workflow every 5 minutes at most.')
  if (runner === 'github' && s.minute.has(0) && s.minute.size === 1) out.push('GitHub is busiest on the hour and may start late or skip it. Pick an odd minute, like 17.')
  return out
}

/** Do the clocks change where you are and not where it runs, or the other way round? Then it moves by an hour for you twice a year. @param {import('./cron.js').Schedule} s @param {string} zone @param {string} home @param {Date} [now] */
export function shifts(s, zone, home, now = new Date()) {
  if (s.hour.size > 6 || zone === home) return false
  const gap = (/** @type {number} */ month) => { const d = new Date(Date.UTC(now.getUTCFullYear(), month, 15)); return (partsIn(d, home).hour - partsIn(d, zone).hour + 24) % 24 }
  return gap(0) !== gap(6)
}
