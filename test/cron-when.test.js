import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { describe, findCrons, nextRuns, parseCron, shifts, surprises } from '../src/index.js'

const shop = fileURLToPath(new URL('../examples/shop', import.meta.url))
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url))
const after = new Date('2026-12-22T13:00:00Z')
const next = (/** @type {string} */ cron, /** @type {object} */ options = {}) => nextRuns(parseCron(cron), { after, count: 3, ...options }).map((d) => d.toISOString().slice(0, 16))

test('works out the next runs', () => {
  assert.deepEqual(next('0 9 * * 1-5'), ['2026-12-23T09:00', '2026-12-24T09:00', '2026-12-25T09:00'])
  assert.deepEqual(next('*/20 13 * * *'), ['2026-12-22T13:20', '2026-12-22T13:40', '2026-12-23T13:00'])
  assert.deepEqual(next('0 0 29 2 *', { count: 1 }), ['2028-02-29T00:00'])
  assert.deepEqual(next('0 0 L * *'), ['2026-12-31T00:00', '2027-01-31T00:00', '2027-02-28T00:00'])
  assert.deepEqual(next('0 0 * jan SUN', { count: 1 }), ['2027-01-03T00:00'])
  assert.deepEqual(next('0 0 * * 7', { count: 1 }), ['2026-12-27T00:00'])
  assert.deepEqual(next('5-59/30 1,2 1 */6 *'), ['2027-01-01T01:05', '2027-01-01T01:35', '2027-01-01T02:05'])
  assert.deepEqual(next('0 0 30 2 *'), [])
})

test('either day is enough when both are given, as in cron itself', () => {
  assert.deepEqual(next('0 0 24 * 5'), ['2026-12-24T00:00', '2026-12-25T00:00', '2027-01-01T00:00'])
})

test('follows the clocks in other time zones', () => {
  assert.deepEqual(next('0 9 * * *', { zone: 'Asia/Karachi', count: 1 }), ['2026-12-23T04:00'])
  // New York: the clocks skip from 2:00 to 3:00 on 14 March 2027, so 2:30 doesn't exist that day
  assert.deepEqual(next('30 2 * * *', { zone: 'America/New_York', after: new Date('2027-03-13T00:00Z') }), ['2027-03-13T07:30', '2027-03-15T06:30', '2027-03-16T06:30'])
})

test('says it in words', () => {
  const say = (/** @type {string} */ c) => describe(parseCron(c))
  assert.equal(say('0 9 * * 1-5'), 'at 09:00 on Monday to Friday')
  assert.equal(say('*/10 * * * *'), 'every 10 minutes')
  assert.equal(say('@hourly'), 'every hour')
  assert.equal(say('0 0 1 1 *'), 'at 00:00 on day 1 of the month in Jan')
  assert.equal(say('30 6 * * *'), 'at 06:30 every day')
})

test('refuses what cron would refuse', () => {
  for (const bad of ['* * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * foo *', '*/0 * * * *', '5-1 * * * *', 'a b c d e']) assert.throws(() => parseCron(bad), Error, bad)
})

test('warns about surprises', () => {
  const warn = (/** @type {string} */ c, /** @type {object} */ o = {}) => surprises(parseCron(c), { zone: 'UTC', now: after, ...o }).join(' ')
  assert.match(warn('0 */5 * * *'), /only 4 hours/)
  assert.match(warn('*/7 * * * *'), /only 4 minutes/)
  assert.match(warn('* 3 * * *'), /60 times/)
  assert.match(warn('0 0 31 * *'), /are skipped/)
  assert.match(warn('0 0 30 2 *'), /never runs/)
  assert.equal(shifts(parseCron('0 9 * * *'), 'UTC', 'Europe/London', after), true)
  assert.equal(shifts(parseCron('0 9 * * *'), 'UTC', 'Asia/Karachi', after), false)
  assert.equal(shifts(parseCron('0 9 * * *'), 'Europe/Paris', 'Europe/London', after), false)
  assert.match(warn('0 9 * * *', { runner: 'github' }), /odd minute/)
  assert.equal(warn('0 9 * * *'), '')
  assert.equal(warn('*/15 9-17 * * 1-5'), '')
})

test('finds schedules wherever they are', () => {
  assert.deepEqual(findCrons(shop).map((f) => [f.cron, f.zone, f.what, `${f.file}:${f.line}`]), [
    ['0 */5 * * *', 'UTC', 'Backup', '.github/workflows/backup.yml:4'],
    ['15 6 * * *', 'Europe/London', '/usr/local/bin/report', 'crontab:3'],
    ['30 18 * * 5', 'Asia/Karachi', 'in code', 'server/jobs.js:3'],
    ['* 4 * * *', 'UTC', 'clean-up', 'supabase/migrations/002_cron.sql:1'],
    ['0 0 30 2 *', 'UTC', 'old-news', 'supabase/migrations/002_cron.sql:2'],
    ['0 9 1 * *', 'UTC', '/api/invoices', 'vercel.json:3'],
    ['0 7 * * 1-5', 'UTC', '/api/reminders', 'vercel.json:4'],
  ])
})

test('the command line', () => {
  const run = (/** @type {string[]} */ ...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: { ...process.env, CRON_WHEN_NOW: after.toISOString() } })
  assert.match(run('0 9 * * *', '--zone', 'Asia/Karachi').stdout, /Wed 23 Dec, 14:00/)
  assert.equal(run('0 9 * * *').status, 0)
  assert.equal(run(shop).status, 1)
  assert.equal(run('0 9 * *').status, 1)
  assert.equal(run('nonsense').status, 2)
  assert.equal(run('0 9 * * *', '--zone', 'Mars').status, 2)
})
