-- Disposable synthetic-only reader fixture; never apply to a hosted project.
create table public.flamewalker_premium_lessons (
 slug text primary key, track_slug text not null, lesson_number integer not null,
 title text not null, summary text not null, status text not null,
 content jsonb not null, updated_at timestamptz not null default now()
);
alter table public.flamewalker_premium_lessons enable row level security;
revoke all on public.flamewalker_premium_lessons from public, anon, authenticated;
grant all on public.flamewalker_premium_lessons to service_role;
insert into public.flamewalker_premium_lessons
(slug,track_slug,lesson_number,title,summary,status,content)
values ('fixture-first-flame','fixture',1,'Synthetic fixture','Not published content','published','{"blocks":[{"text":"Synthetic test content only"}]}'),
('fixture-held','fixture',2,'Synthetic held fixture','Not published content','editorial_review','{"blocks":[{"text":"Synthetic held test content"}]}');

-- Synthetic receipt contract, not a hosted migration.
create table public.stripe_webhook_events (
 event_id text primary key, event_type text not null, event_created_at timestamptz not null,
 livemode boolean not null, object_ref text, status text not null, received_at timestamptz not null,
 user_id uuid references auth.users(id), processed_at timestamptz, error_message text
);
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public, anon, authenticated;
grant all on public.stripe_webhook_events to service_role;
