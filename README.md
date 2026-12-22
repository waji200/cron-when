# cron-when

**When do your cron jobs really run?** Finds every schedule in a repo and shows the next runs on your own clock.

![cron-when listing the schedules of a project, with their next runs and a warning for one that never runs](assets/demo.svg)

```sh
npx github:waji200/cron-when                  # everything in this folder
npx github:waji200/cron-when "0 9 * * 1-5"    # one schedule
```

It looks in `vercel.json`, GitHub workflows, `wrangler` files, SQL with `pg_cron`, crontabs, and code that uses something like `node-cron`.

## Why

Vercel, GitHub Actions and Cloudflare read a schedule in UTC. So does Supabase. You don't live there. `0 9 * * *` is 2 in the afternoon in Karachi and 4 in the morning in New York, except in summer, when it's 5.

It also points out what cron does that nobody expects:

- `0 */5 * * *` isn't every five hours. It starts over at midnight, so the last gap is four.
- `0 9 13 * 5` isn't Friday the 13th. It's every 13th *and* every Friday.
- `* 4 * * *` runs 60 times.
- `0 0 31 * *` skips five months a year, and `0 0 30 2 *` never runs.
- GitHub warns that jobs on the hour may start late or not at all.

## Options

| | |
| --- | --- |
| `--zone Asia/Karachi` | your time zone, when it isn't this computer's |
| `--in Europe/London` | the zone that a single schedule runs in |
| `--count 10` | how many runs |
| `--json` | for scripts |

It exits with 1 when a schedule can't be read or never runs, so it works as a check in CI.

A time zone written next to the schedule is used: `CRON_TZ` in a crontab, `timezone:` in code. For code without one it assumes the server's clock is on UTC. A `pg_cron` job that a later migration schedules again counts once.

No dependencies. MIT © Wajahat Baig
