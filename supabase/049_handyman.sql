-- HANDYMAN: things to fix at each venue, and Ruben's list to fix them from.

create table if not exists handyman_items (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id),
  title text not null,
  detail text,
  priority text not null default 'normal'
    check (priority in ('urgent', 'high', 'normal', 'low')),
  due date not null,
  photo_paths text[] not null default '{}',
  requested_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- app: staff added it. whatsapp: Cal picked it up from the chat.
  -- email: from an open list B sent Ruben. walk: from a walkthrough.
  source text not null default 'app'
    check (source in ('app', 'whatsapp', 'email', 'walk')),
  -- Where it came from, so a daily scan never adds the same message twice.
  source_ref text,
  done_at timestamptz,
  done_by text,
  done_note text,
  done_photo_path text,
  escalated_at timestamptz,
  escalated_by text,
  escalation_note text,
  bump_count integer not null default 0,
  bumped_at timestamptz,
  active boolean not null default true
);

create unique index if not exists handyman_items_source_ref
  on handyman_items (source, source_ref) where source_ref is not null;
create index if not exists handyman_items_open
  on handyman_items (venue_id) where active and done_at is null;

alter table handyman_items enable row level security;

-- The handyman's PIN opens HANDYMAN and nothing else. Kept out of admin_pins
-- on purpose: a row there with no venue is a CH leader's master key.
create table if not exists handyman_pins (
  id uuid primary key default gen_random_uuid(),
  pin text not null unique,
  label text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table handyman_pins enable row level security;
