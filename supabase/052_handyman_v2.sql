-- HANDYMAN, second pass from B's review.
--
-- first_flagged: when the problem was first raised anywhere (a Lloyd's ticket,
--   a walkthrough). Shown on its own. The due date counts from the day the
--   item came onto HANDYMAN (created_at), so an old ticket is not "overdue"
--   the day it arrives.
-- trade: HANDYMAN is handyman work. Plumbing, electrical, refrigeration and
--   cleaning stay on record, flagged to B, off Ruben's list.
-- question / answer: an item B asked something about shows "Needs answer"
--   until someone replies.
alter table handyman_items
  add column if not exists first_flagged date,
  add column if not exists trade text not null default 'handyman'
    check (trade in ('handyman','plumbing','electrical','refrigeration','cleaning')),
  add column if not exists question text,
  add column if not exists answer text,
  add column if not exists answered_by text,
  add column if not exists answered_at timestamptz;

alter table handyman_events drop constraint if exists handyman_events_kind_check;
alter table handyman_events add constraint handyman_events_kind_check
  check (kind in ('added','done','reopened','escalated','bumped','removed','answered','retagged'));

-- Every item so far: first flagged on the day it was recorded as opened.
update handyman_items
  set first_flagged = (created_at at time zone 'America/Los_Angeles')::date
  where first_flagged is null;

-- The Dec 28 open list came onto HANDYMAN on Dec 28. Due counts from there.
update handyman_items
  set created_at = '2026-12-28T19:19:44Z',
      due = date '2026-12-28' + case priority when 'urgent' then 1 when 'high' then 3 when 'normal' then 7 else 14 end
  where source = 'email';

-- "Question from B: ..." moves out of the detail into the question.
update handyman_items
  set question = trim(substring(detail from 'Question from B: (.*)$')),
      detail = nullif(trim(regexp_replace(detail, '\s*Question from B: .*$', '')), '')
  where detail ~ 'Question from B: ';
