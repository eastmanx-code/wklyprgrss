-- HANDYMAN history: one row per thing anyone did to an item, never edited or
-- deleted. A reopen clears the done fields on the item; the history keeps who
-- marked it done, when, with what note and photo.
create table if not exists handyman_events (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references handyman_items(id),
  at timestamptz not null default now(),
  actor text not null,
  kind text not null check (kind in ('added','done','reopened','escalated','bumped','removed')),
  note text,
  photo_path text
);

create index if not exists handyman_events_item on handyman_events (item_id, at);

alter table handyman_events enable row level security;

-- Every item already on the list gets the row for when it was added.
insert into handyman_events (item_id, at, actor, kind, note)
select id, created_at, coalesce(requested_by, 'Unknown'), 'added',
       case source when 'email' then 'From the Dec 28 open list' when 'whatsapp' then 'From WhatsApp' else null end
from handyman_items
where not exists (select 1 from handyman_events e where e.item_id = handyman_items.id and e.kind = 'added');
