-- HANDYMAN third pass, from EOS's review.
-- location_detail: "where exactly", typed when a job is added or edited.
-- assignee: who is on a job, for the work that is not Ruben's (the gas line).
-- 'edited' history rows for the new Edit.
alter table handyman_items
  add column if not exists location_detail text,
  add column if not exists assignee text;

alter table handyman_events drop constraint if exists handyman_events_kind_check;
alter table handyman_events add constraint handyman_events_kind_check
  check (kind in ('added','done','reopened','escalated','bumped','removed','answered','retagged','edited'));
