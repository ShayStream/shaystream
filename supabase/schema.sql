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
  spotify_url text,
  kinescope_id text,
  audience_roles text[] not null default array['Family']::text[],
  lyrics text,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tracks
  add column if not exists suno_url text;

alter table public.tracks
  add column if not exists spotify_url text;

alter table public.tracks
  add column if not exists audience_roles text[] not null
    default array['Family', 'Others']::text[];

alter table public.tracks
  alter column audience_roles set default array['Family']::text[];

alter table public.tracks
  drop constraint if exists tracks_audience_roles_check;

alter table public.tracks
  add constraint tracks_audience_roles_check
  check (
    cardinality(audience_roles) > 0
    and audience_roles <@ array['Family', 'Others']::text[]
  );

alter table public.tracks enable row level security;

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'Others'
    check (role in ('Admin', 'Family', 'Others')),
  created_at timestamptz not null default now()
);

alter table public.user_roles enable row level security;

grant select on public.user_roles to authenticated;

create table if not exists public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  first_name text not null check (length(btrim(first_name)) > 0),
  last_name text not null check (length(btrim(last_name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

grant select, insert, update on public.profiles to authenticated;

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Users can create their own profile" on public.profiles;
create policy "Users can create their own profile"
  on public.profiles for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create or replace function public.current_account_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select user_roles.role
      from public.user_roles
      where user_roles.user_id = auth.uid()
    ),
    'Others'
  );
$$;

revoke all on function public.current_account_role() from public;
grant execute on function public.current_account_role() to anon, authenticated;

create or replace function public.seed_default_account_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_name text := nullif(btrim(new.raw_user_meta_data ->> 'first_name'), '');
  last_name text := nullif(btrim(new.raw_user_meta_data ->> 'last_name'), '');
begin
  if first_name is null or last_name is null then
    raise exception 'First and last name are required to create an account.';
  end if;

  insert into public.profiles (user_id, first_name, last_name)
  values (new.id, first_name, last_name)
  on conflict (user_id) do nothing;

  insert into public.user_roles (user_id, role)
  values (new.id, 'Others')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists seed_family_account_role on auth.users;
drop trigger if exists seed_default_account_role on auth.users;
drop function if exists public.seed_family_account_role();
create trigger seed_default_account_role
  after insert on auth.users
  for each row execute function public.seed_default_account_role();

insert into public.profiles (user_id, first_name, last_name)
select
  auth_users.id,
  btrim(auth_users.raw_user_meta_data ->> 'first_name'),
  btrim(auth_users.raw_user_meta_data ->> 'last_name')
from auth.users as auth_users
where nullif(btrim(auth_users.raw_user_meta_data ->> 'first_name'), '') is not null
  and nullif(btrim(auth_users.raw_user_meta_data ->> 'last_name'), '') is not null
on conflict (user_id) do nothing;

insert into public.user_roles (user_id, role)
select auth_users.id, 'Others'
from auth.users as auth_users
on conflict (user_id) do nothing;

drop function if exists public.admin_list_account_roles();
create or replace function public.admin_list_account_roles()
returns table (email text, first_name text, last_name text, role text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_account_role() <> 'Admin' then
    raise exception 'Only Admin accounts can view account roles.';
  end if;

  return query
    select auth_users.email::text, profiles.first_name, profiles.last_name, user_roles.role
    from auth.users as auth_users
    join public.user_roles on user_roles.user_id = auth_users.id
    left join public.profiles on profiles.user_id = auth_users.id
    order by auth_users.email;
end;
$$;

create or replace function public.admin_set_account_role(
  target_email text,
  target_role text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_count integer;
begin
  if public.current_account_role() <> 'Admin' then
    raise exception 'Only Admin accounts can change account roles.';
  end if;

  if target_role not in ('Admin', 'Family', 'Others') then
    raise exception 'Choose Admin, Family, or Others.';
  end if;

  update public.user_roles
  set role = target_role
  from auth.users
  where user_roles.user_id = auth.users.id
    and lower(auth.users.email) = lower(trim(target_email));

  get diagnostics updated_count = row_count;
  if updated_count = 0 then
    raise exception 'No account found with that email. Create it in Supabase Authentication first.';
  end if;
end;
$$;

revoke all on function public.admin_list_account_roles() from public;
revoke all on function public.admin_set_account_role(text, text) from public;
grant execute on function public.admin_list_account_roles() to authenticated;
grant execute on function public.admin_set_account_role(text, text) to authenticated;

drop policy if exists "Users can read their own account role" on public.user_roles;
create policy "Users can read their own account role"
  on public.user_roles for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "Admins can read all account roles" on public.user_roles;
create policy "Admins can read all account roles"
  on public.user_roles for select
  to authenticated
  using (public.current_account_role() = 'Admin');

grant select on public.tracks to anon, authenticated;
grant insert, update, delete on public.tracks to authenticated;

drop policy if exists "Anyone can read the family library" on public.tracks;
drop policy if exists "Readers can read their assigned family library" on public.tracks;
create policy "Readers can read their assigned family library"
  on public.tracks for select
  to anon, authenticated
  using (
    public.current_account_role() in ('Admin', 'Family')
    or audience_roles @> array[public.current_account_role()]::text[]
  );

drop policy if exists "Signed-in users can add family music" on public.tracks;
drop policy if exists "Admins can add family music" on public.tracks;
create policy "Admins can add tracks"
  on public.tracks for insert
  to authenticated
  with check (public.current_account_role() = 'Admin');

drop policy if exists "Signed-in users can update family music" on public.tracks;
drop policy if exists "Admins can update family music" on public.tracks;
create policy "Admins can update tracks"
  on public.tracks for update
  to authenticated
  using (public.current_account_role() = 'Admin')
  with check (public.current_account_role() = 'Admin');

drop policy if exists "Signed-in users can remove family music" on public.tracks;
drop policy if exists "Admins can remove family music" on public.tracks;
create policy "Admins can remove tracks"
  on public.tracks for delete
  to authenticated
  using (public.current_account_role() = 'Admin');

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
drop policy if exists "Admins can upload family media" on storage.objects;
create policy "Admins can upload family media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'family-media'
    and public.current_account_role() = 'Admin'
  );

drop policy if exists "Signed-in users can update family media" on storage.objects;
drop policy if exists "Admins can update family media" on storage.objects;
create policy "Admins can update family media"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'family-media' and public.current_account_role() = 'Admin')
  with check (bucket_id = 'family-media' and public.current_account_role() = 'Admin');

drop policy if exists "Signed-in users can remove family media" on storage.objects;
drop policy if exists "Admins can remove family media" on storage.objects;
create policy "Admins can remove family media"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'family-media' and public.current_account_role() = 'Admin');
