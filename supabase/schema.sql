-- Guess the Who (Cater Care Team): run this once in Supabase → SQL Editor → New query → Run.
-- Safe to re-run: it only creates what is missing.

create extension if not exists pgcrypto;

-- Faces the host uploads in /admin
create table if not exists faces (
  id uuid primary key default gen_random_uuid(),
  answer text not null,                       -- official spelling the boxes follow
  image_path text not null,                   -- path inside the "faces" storage bucket
  image_url text not null,                    -- public URL
  img_w int not null default 1000,
  img_h int not null default 1000,
  eyes_crop jsonb not null default '{"x":0.1,"y":0.28,"w":0.8,"h":0.2}', -- fractions of the image
  show_full_photo boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- One row per party/game
create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique,
  phase text not null default 'lobby' check (phase in ('lobby', 'question', 'final')),
  round_index int not null default -1,
  current_round_id uuid,
  round_started_at timestamptz,
  round_ends_at timestamptz,
  round_seconds int not null default 30,
  close_rule boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Teams: each has its own QR code (made in /qr-generator). Teams outlive games,
-- so printed QR codes keep working when the host starts a new game.
create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_key text not null unique,
  code text not null unique,                  -- goes in the QR link: /join?team=CODE
  created_at timestamptz not null default now()
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  display_name text not null,
  name_key text not null,
  device_token text,
  kicked boolean not null default false,
  joined_at timestamptz not null default now(),
  unique (session_id, name_key)
);
create index if not exists players_token_idx on players (device_token);
alter table players add column if not exists team_id uuid references teams(id) on delete set null;

create table if not exists rounds (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  round_index int not null,
  face_id uuid references faces(id) on delete set null,
  answer_text text not null,
  pattern jsonb not null,
  letters jsonb not null,                     -- expected letters (never sent to phones before the end)
  hint_plan jsonb not null,
  started_at timestamptz not null,
  ends_at timestamptz not null,
  sudden_death boolean not null default false,
  eligible uuid[],                            -- sudden death: only these players answer
  scored_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists rounds_session_idx on rounds (session_id);

create table if not exists answers (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  player_id uuid not null references players(id) on delete cascade,
  draft jsonb,
  final jsonb,
  submitted_at timestamptz,
  ms_left int,
  result text check (result in ('correct', 'close', 'wrong', 'blank')),
  points int not null default 0,
  accepted boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (round_id, player_id)
);

-- Security: browsers may only READ the sessions table (for live updates).
-- Everything else goes through the app's API routes with the service key.
alter table faces enable row level security;
alter table teams enable row level security;
alter table sessions enable row level security;
alter table players enable row level security;
alter table rounds enable row level security;
alter table answers enable row level security;

-- Table access for the Data API (needed when "Grant API access to new tables automatically" is off).
-- The server uses service_role for everything; browsers (anon) may only read sessions, and RLS still applies.
grant usage on schema public to anon, authenticated, service_role;
grant all on faces, teams, sessions, players, rounds, answers to service_role;
grant select on sessions to anon, authenticated;

drop policy if exists "public read sessions" on sessions;
create policy "public read sessions" on sessions for select using (true);

-- Live updates: push changes to the sessions table to every screen
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'sessions'
  ) then
    alter publication supabase_realtime add table sessions;
  end if;
end $$;

-- Public bucket for face photos (uploads happen server-side)
insert into storage.buckets (id, name, public)
values ('faces', 'faces', true)
on conflict (id) do nothing;

-- Tell the Data API about new tables/columns right away
-- (fixes "Could not find the table ... in the schema cache").
notify pgrst, 'reload schema';
