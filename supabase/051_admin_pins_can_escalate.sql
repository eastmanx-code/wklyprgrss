-- HANDYMAN: BEAST PRIORITY is B's alone. The PIN that may set it is marked
-- here; the env master key (B's) may too. Every other CH PIN may not.
alter table admin_pins add column if not exists can_escalate boolean not null default false;
update admin_pins set can_escalate = true where label = 'Brian' and venue_id is null;
