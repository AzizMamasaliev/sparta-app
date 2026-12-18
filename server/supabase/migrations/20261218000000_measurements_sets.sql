-- Calf measurement; "tonnes" rewards replaced with set counts; reward_metrics gains sets/reps.
alter table body_metrics add column if not exists calf_cm numeric(5,1);
update achievements set metric = 'sets', goal = 100, title_uz = '100 ta yondashuv', title_ru = '100 подходов', desc_uz = 'Jami 100 ta yondashuv bajardingiz', desc_ru = 'Выполнили 100 подходов' where id = 'volume_10t';
update achievements set metric = 'sets', goal = 500, title_uz = '500 ta yondashuv', title_ru = '500 подходов', desc_uz = 'Jami 500 ta yondashuv', desc_ru = 'Выполнили 500 подходов' where id = 'volume_50t';
update achievements set metric = 'sets', goal = 1000, title_uz = '1 000 ta yondashuv', title_ru = '1 000 подходов', desc_uz = 'Jami 1 000 ta yondashuv', desc_ru = 'Выполнили 1 000 подходов' where id = 'volume_100t';
-- reward_metrics(): see applied migration "measurements_sets_rewards" (adds 'sets' and 'reps' from workout_sets).
