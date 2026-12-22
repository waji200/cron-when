#!/usr/bin/env node
import { existsSync, statSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { describe, findCrons, nextRuns, parseCron, shifts, surprises } from './index.js'

const HELP = `
  cron-when [folder]          every schedule in a repo, with the next runs in your time zone
  cron-when "0 9 * * 1-5"     one schedule

  --zone <Europe/London>      your time zone. The default is this computer's
  --in <zone>                 the time zone the one schedule runs in. The default is UTC
  --count <n>                 how many runs to show
  --json                      the result as JSON

  Exits with 1 when a schedule can't be read or never runs.
`
const color = Boolean(process.env.FORCE_COLOR) || (process.stdout.isTTY && !process.env.NO_COLOR)
const paint = (/** @type {number} */ a, /** @type {number} */ b) => (/** @type {string | number} */ s) => (color ? `\x1b[${a}m${s}\x1b[${b}m` : String(s))
const bold = paint(1, 22), dim = paint(2, 22), red = paint(31, 39), yellow = paint(33, 39), green = paint(32, 39), cyan = paint(36, 39)
const RUNNERS = { vercel: 'Vercel', github: 'GitHub Actions', postgres: 'pg_cron', cloudflare: 'Cloudflare', crontab: 'crontab', code: 'code' }

const { values, positionals } = parseArgs({ allowPositionals: true, options: { zone: { type: 'string' }, in: { type: 'string', default: 'UTC' }, count: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } })
/** @param {string} text @returns {never} */
const stop = (text) => {
  console.error(`\n  ${text}\n`)
  process.exit(2)
}
if (values.help) {
  console.log(HELP)
  process.exit(0)
}
const home = values.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
for (const z of [home, values.in]) try { new Intl.DateTimeFormat('en', { timeZone: z }) } catch { stop(`${z} is not a time zone I know. They look like Asia/Karachi.`) }

const input = positionals[0] ?? '.'
const single = !existsSync(input)
if (!single && !statSync(input).isDirectory()) stop('Give me a folder or a schedule in quotes.')
if (single && !/\s|^@/.test(input)) stop(`${input} is not a folder, and not a schedule either.`)
/** @type {import('./find.js').Found[]} */
const found = single ? [{ cron: positionals.join(' '), zone: values.in, file: '', line: 0, what: '', runner: 'crontab' }] : findCrons(input)

const now = process.env.CRON_WHEN_NOW ? new Date(process.env.CRON_WHEN_NOW) : new Date()
const count = Number(values.count ?? (single ? 5 : 2))
const results = found.map((f) => {
  try {
    const s = parseCron(f.cron)
    return { ...f, says: describe(s), runs: nextRuns(s, { zone: f.zone, after: now, count }), shifts: shifts(s, f.zone, home, now), surprises: surprises(s, { zone: f.zone, ...(single ? {} : { runner: f.runner }), now }), error: null }
  } catch (error) {
    return { ...f, says: '', runs: [], shifts: false, surprises: [], error: /** @type {Error} */ (error).message }
  }
})
process.exitCode = results.some((r) => r.error || !r.runs.length) ? 1 : 0

if (values.json) console.log(JSON.stringify({ zone: home, schedules: results }, null, 2))
else if (!results.length) console.log(`\n  No schedules in here. I look in vercel.json, GitHub workflows, wrangler files, SQL with pg_cron, crontabs and code.\n`)
else {
  const show = new Intl.DateTimeFormat('en-GB', { timeZone: home, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const place = home.split('/').at(-1)?.replaceAll('_', ' ')
  const out = ['', `  ${dim(`Times in ${place}, where it is ${show.format(now)}`)}`, '']
  for (const r of results) {
    if (r.what) out.push(`  ${bold(r.what)}  ${dim(`${RUNNERS[r.runner]}, ${r.file}:${r.line}`)}`)
    out.push(`  ${cyan(r.cron)}  ${r.error ? red(r.error) : `${r.says}${dim(`, ${r.zone}`)}`}`)
    if (r.runs.length) out.push(`  ${green('next')}  ${r.runs.map((d) => show.format(d)).join(dim('  then  '))}`)
    for (const s of r.surprises) out.push(`  ${yellow('!')} ${s}`)
    out.push('')
  }
  const moved = results.filter((r) => r.shifts && r.runs.length)
  if (moved.length) out.push(`  ${yellow('!')} ${single ? 'It moves' : moved.length === results.length && moved.length > 1 ? 'All of them move' : `${moved.map((r) => r.what).join(', ')} ${moved.length === 1 ? 'moves' : 'move'}`} by an hour for you when the clocks change in ${place}.`, '')
  console.log(out.join('\n'))
}
