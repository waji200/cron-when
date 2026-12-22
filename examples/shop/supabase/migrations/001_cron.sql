select cron.schedule('clean-up', '* 3 * * *', $$ delete from sessions where expired $$);
