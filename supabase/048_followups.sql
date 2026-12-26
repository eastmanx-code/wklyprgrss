-- 048: Follow-ups (applied 2026-12-25).
--
-- A tasking area of its own, apart from the nightly checklists, the weekly
-- board and the walkthroughs. A CH leader assigns a follow-up to a venue and a
-- named assignee with a due date; the venue's manager marks it done. No scoring,
-- no nightly signing: a to-do that closes once, with who asked, who did it and
-- when.
create table if not exists public.followups (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id),
  title text not null check (char_length(title) between 1 and 300),
  assignee text not null default 'Venue' check (char_length(assignee) between 1 and 80),
  detail text check (detail is null or char_length(detail) <= 1000),
  due date not null,
  needs_photo boolean not null default false,
  photo_path text,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at timestamptz,
  done_by text,
  done_note text check (done_note is null or char_length(done_note) <= 500),
  done_photo_path text,
  active boolean not null default true
);

create index if not exists followups_open_idx
  on public.followups (venue_id, due)
  where active and done_at is null;

create index if not exists followups_done_idx
  on public.followups (done_at desc)
  where done_at is not null;

-- Read and written only by the server with the service role, like every other
-- table here. Row level security on with no policies keeps the public key out.
alter table public.followups enable row level security;

create index if not exists followups_assignee_idx
  on public.followups (lower(assignee))
  where active and done_at is null;

-- A running thread on each task: CH leaders and the venue's manager keep
-- adding notes as it moves, each with who wrote it and when.
create table if not exists public.followup_comments (
  id uuid primary key default gen_random_uuid(),
  followup_id uuid not null references public.followups(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  author text not null check (char_length(author) between 1 and 80),
  created_at timestamptz not null default now()
);

create index if not exists followup_comments_task_idx
  on public.followup_comments (followup_id, created_at);

alter table public.followup_comments enable row level security;

-- "Got it": the assignee or the venue's manager confirms they saw the task.
alter table public.followups
  add column if not exists ack_at timestamptz,
  add column if not exists ack_by text check (ack_by is null or char_length(ack_by) <= 80);
