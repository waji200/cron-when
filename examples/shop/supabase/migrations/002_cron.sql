select cron.schedule('clean-up', '* 4 * * *', $$ delete from sessions where expired $$);
select cron.schedule('old-news', '0 0 30 2 *', $$ delete from news $$);
