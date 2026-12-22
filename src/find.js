import fs from 'node:fs'
import path from 'node:path'

/** @typedef {{ cron: string, zone: string, file: string, line: number, what: string, runner: 'vercel' | 'github' | 'postgres' | 'cloudflare' | 'crontab' | 'code', broken?: string }} Found */

const lineOf = (/** @type {string} */ text, /** @type {number} */ index) => text.slice(0, index).split('\n').length
const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', 'coverage', 'vendor', 'test', 'tests', '__tests__', 'fixtures'])

/** Every schedule in a project. @param {string} root @returns {Found[]} */
export function findCrons(root) {
  /** @type {Found[]} */
  const found = []
  const visit = (/** @type {string} */ dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) { visit(full); continue }
      const file = path.relative(root, full).split(path.sep).join('/')
      const reader = readerFor(file)
      if (!reader || fs.statSync(full).size > 1e6) continue
      found.push(...reader(fs.readFileSync(full, 'utf8')).map((f) => ({ ...f, file })))
    }
  }
  visit(root)
  found.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
  // scheduling a pg_cron job again under the same name replaces it, so only the last migration counts
  return found.filter((f, i) => f.runner !== 'postgres' || !found.slice(i + 1).some((g) => g.runner === 'postgres' && g.what === f.what))
}

/** @param {string} file @returns {((text: string) => Omit<Found, 'file'>[]) | null} */
function readerFor(file) {
  if (/(^|\/)vercel\.json$/.test(file)) return vercel
  if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(file)) return github
  if (/(^|\/)wrangler\.(toml|jsonc?)$/.test(file)) return cloudflare
  if (/\.sql$/.test(file)) return postgres
  if (/(^|\/)(crontab|[\w.-]+\.cron(tab)?)$/.test(file)) return crontab
  if (/\.[cm]?[jt]sx?$/.test(file) && !/\.(test|spec)\./.test(file)) return code
  return null
}

/** @param {string} text */
function vercel(text) {
  let crons
  try { crons = JSON.parse(text).crons } catch { return [] }
  /** @type {Omit<Found, 'file'>[]} */
  const out = []
  let from = Math.max(0, text.indexOf('"crons"'))
  for (const c of Array.isArray(crons) ? crons : []) {
    const at = text.indexOf(JSON.stringify(c.schedule), from)
    if (at >= 0) from = at + 1
    out.push({ cron: String(c.schedule), zone: 'UTC', line: lineOf(text, Math.max(0, at)), what: String(c.path), runner: 'vercel' })
  }
  return out
}

/** @param {string} text */
function github(text) {
  const name = /^name:\s*["']?(.+?)["']?\s*$/m.exec(text)?.[1] ?? 'workflow'
  /** @type {Omit<Found, 'file'>[]} */
  const out = []
  for (const m of text.matchAll(/^[ \t]*-?[ \t]*cron:[ \t]*(?:"([^"\n]+)"|'([^'\n]+)'|([^#\n]+))(.*(?:\n[ \t]+timezone:[ \t]*["']?([\w/+-]+))?)/gm)) {
    out.push({ cron: (m[1] ?? m[2] ?? m[3]).trim(), zone: m[5] ?? 'UTC', line: lineOf(text, m.index + m[0].indexOf('cron')), what: name, runner: 'github' })
  }
  return out
}

/** @param {string} text */
function postgres(text) {
  /** @type {Omit<Found, 'file'>[]} */
  const out = []
  for (const m of text.matchAll(/cron\.schedule(?:_in_database)?\s*\(\s*(?:'((?:[^']|'')+)'\s*,\s*)?'((?:[^']|'')+)'\s*,/gi)) {
    const [name, cron] = [m[1], m[2]]
    if (/^\d+ seconds?$/i.test(cron)) continue // pg_cron's own way to run every few seconds
    out.push({ cron, zone: 'UTC', line: lineOf(text, m.index), what: name ?? 'a pg_cron job', runner: 'postgres' })
  }
  return out
}

/** @param {string} text */
function cloudflare(text) {
  const list = /["']?crons["']?\s*[=:]\s*\[([^\]]*)\]/.exec(text)
  return list ? [...list[1].matchAll(/["']([^"']+)["']/g)].map((m) => /** @type {Omit<Found, 'file'>} */ ({ cron: m[1], zone: 'UTC', line: lineOf(text, list.index + list[0].indexOf(m[0])), what: 'scheduled()', runner: 'cloudflare' })) : []
}

/** @param {string} text */
function crontab(text) {
  let zone = ''
  return text.split('\n').flatMap((line, i) => {
    const tz = /^\s*(?:CRON_)?TZ\s*=\s*["']?([\w/+-]+)/.exec(line)
    if (tz) zone = tz[1]
    const m = /^\s*((?:[\d*][\w*,/-]*\s+){2}[\w*?,/-]+\s+[\w*,/-]+\s+[\w*,/-]+|@(?:yearly|annually|monthly|weekly|daily|midnight|hourly))\s+(\S.*)$/.exec(line)
    return m ? [/** @type {Omit<Found, 'file'>} */ ({ cron: m[1], zone: zone || Intl.DateTimeFormat().resolvedOptions().timeZone, line: i + 1, what: m[2].slice(0, 60), runner: 'crontab' })] : []
  })
}

/** cron.schedule('0 9 * * *', …), new CronJob('…'), schedule: '…' @param {string} text */
function code(text) {
  if (!/cron|schedule/i.test(text)) return []
  /** @type {Omit<Found, 'file'>[]} */
  const out = []
  const FIELD = '[\\d*][\\d*,/-]*'
  for (const m of text.matchAll(new RegExp(`(\\bschedule|\\bcron\\w*|\\bCronJob|\\bCron|\\bpattern)\\b[\\s:=(\\[{]*(?:\\w+\\s*:\\s*)?(["'\`])(${FIELD}(?:\\s+${FIELD}){3}\\s+[\\w*,/-]+)\\2([^\\n]{0,200})`, 'gi'))) {
    const zone = /(?:time_?zone|\btz)["']?\s*:\s*["']([\w/+-]+)["']/i.exec(m[4])?.[1]
    out.push({ cron: m[3], zone: zone ?? 'UTC', line: lineOf(text, m.index), what: zone ? 'in code' : 'in code, on the server\'s clock', runner: 'code' })
  }
  return out
}
