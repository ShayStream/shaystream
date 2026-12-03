create extension if not exists pgcrypto;

create table if not exists public.tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text not null default '',
  album text not null default '',
  media_type text not null default 'audio'
    check (media_type in ('audio', 'video', 'both')),
  audio_path text,
  suno_url text,
  kinescope_id text,
  lyrics text,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tracks
  add column if not exists suno_url text;

alter table public.tracks enable row level security;

grant select on public.tracks to anon, authenticated;
grant insert, update, delete on public.tracks to authenticated;

drop policy if exists "Anyone can read the family library" on public.tracks;
create policy "Anyone can read the family library"
  on public.tracks for select
  to anon, authenticated
  using (true);

drop policy if exists "Signed-in users can add family music" on public.tracks;
create policy "Signed-in users can add family music"
  on public.tracks for insert
  to authenticated
  with check (true);

drop policy if exists "Signed-in users can update family music" on public.tracks;
create policy "Signed-in users can update family music"
  on public.tracks for update
  to authenticated
  using (true)
  with check (true);

drop policy if exists "Signed-in users can remove family music" on public.tracks;
create policy "Signed-in users can remove family music"
  on public.tracks for delete
  to authenticated
  using (true);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'family-media',
  'family-media',
  true,
  104857600,
  array['audio/mpeg', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Anyone can stream family media" on storage.objects;
create policy "Anyone can stream family media"
  on storage.objects for select
  to public
  using (bucket_id = 'family-media');

drop policy if exists "Signed-in users can upload family media" on storage.objects;
create policy "Signed-in users can upload family media"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'family-media');

drop policy if exists "Signed-in users can update family media" on storage.objects;
create policy "Signed-in users can update family media"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'family-media')
  with check (bucket_id = 'family-media');

drop policy if exists "Signed-in users can remove family media" on storage.objects;
create policy "Signed-in users can remove family media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'family-media');
