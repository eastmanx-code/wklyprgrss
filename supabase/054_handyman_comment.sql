-- HANDYMAN comments: anyone's note on a job, kept in its history.
alter table handyman_events drop constraint if exists handyman_events_kind_check;
alter table handyman_events add constraint handyman_events_kind_check
  check (kind in ('added','done','reopened','escalated','bumped','removed','answered','retagged','edited','comment'));
