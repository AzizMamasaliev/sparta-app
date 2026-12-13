-- Why a user stopped: after a paid subscription, after a trial, or simply inactive for 14+ days.
alter table churn_reasons add column if not exists context text not null default 'subscription'
  check (context in ('subscription', 'trial', 'inactive'));
update churn_reasons set context = 'trial' where was_trial;
