import cron from 'node-cron'

cron.schedule('30 18 * * 5', () => sendSummary(), { timezone: 'Asia/Karachi' })
