-- Raaga PWA — Phase 9C-2: Final Hardened Favorites & Playlists Cloud Sync Migration

-- 1. Server-enforced metadata, revision & ownership protection
create or replace function public.raaga_enforce_sync_metadata()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := pg_catalog.clock_timestamp();
  if tg_table_name = 'user_playlists' then
    if tg_op = 'INSERT' then
      new.revision := 1;
      new.created_at := pg_catalog.clock_timestamp();
    elsif tg_op = 'UPDATE' then
      if new.user_id is distinct from old.user_id then
        raise exception 'Cannot change playlist ownership';
      end if;
      new.revision := old.revision + 1;
    end if;
  end if;
  return new;
end;
$$;

-- 2. Tables
create table if not exists public.user_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  song_id text not null check (length(trim(song_id)) > 0),
  name text not null,
  language text not null default 'Unknown',
  duration integer,
  album_name text not null default 'Single',
  album_id text,
  artists text not null default 'Unknown artist',
  artwork text not null default '',
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (user_id, song_id)
);

create table if not exists public.user_favorite_tombstones (
  user_id uuid not null references auth.users(id) on delete cascade,
  song_id text not null check (length(trim(song_id)) > 0),
  deleted_at timestamptz not null default pg_catalog.clock_timestamp(),
  primary key (user_id, song_id)
);

create table if not exists public.user_playlists (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  songs jsonb not null default '[]'::jsonb check (jsonb_typeof(songs) = 'array'),
  revision integer not null default 1 check (revision >= 1),
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp(),
  deleted_at timestamptz
);

-- 3. Indexes
create index if not exists idx_user_favorites_user_updated
  on public.user_favorites (user_id, updated_at desc);

create index if not exists idx_user_favorite_tombstones_user_deleted
  on public.user_favorite_tombstones (user_id, deleted_at desc);

create index if not exists idx_user_playlists_user_updated
  on public.user_playlists (user_id, updated_at desc);

-- 4. Triggers
drop trigger if exists trg_user_favorites_sync_meta on public.user_favorites;
create trigger trg_user_favorites_sync_meta
  before insert or update on public.user_favorites
  for each row execute function public.raaga_enforce_sync_metadata();

drop trigger if exists trg_user_playlists_sync_meta on public.user_playlists;
create trigger trg_user_playlists_sync_meta
  before insert or update on public.user_playlists
  for each row execute function public.raaga_enforce_sync_metadata();

-- 5. Row Level Security (RLS) & Table Grants
alter table public.user_favorites enable row level security;
alter table public.user_favorite_tombstones enable row level security;
alter table public.user_playlists enable row level security;

revoke all on table public.user_favorites from public, anon, authenticated;
grant select on table public.user_favorites to authenticated;

revoke all on table public.user_favorite_tombstones from public, anon, authenticated;
grant select on table public.user_favorite_tombstones to authenticated;

revoke all on table public.user_playlists from public, anon, authenticated;
grant select, insert, update, delete on table public.user_playlists to authenticated;

drop policy if exists "Users read own favorites" on public.user_favorites;
create policy "Users read own favorites"
  on public.user_favorites for select
  using (auth.uid() = user_id);

drop policy if exists "Users read own favorite tombstones" on public.user_favorite_tombstones;
create policy "Users read own favorite tombstones"
  on public.user_favorite_tombstones for select
  using (auth.uid() = user_id);

drop policy if exists "Users manage own playlists" on public.user_playlists;
create policy "Users manage own playlists"
  on public.user_playlists for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 6. Atomic RPC: Delete favorite & record tombstone under 64-bit advisory lock
create or replace function public.raaga_delete_favorite(p_song_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || p_song_id, 0)
  );
  v_now := pg_catalog.clock_timestamp();

  delete from public.user_favorites
  where user_id = v_uid and song_id = p_song_id;

  insert into public.user_favorite_tombstones (user_id, song_id, deleted_at)
  values (v_uid, p_song_id, v_now)
  on conflict (user_id, song_id)
  do update set deleted_at = excluded.deleted_at;
end;
$$;

-- 7. Atomic RPC: Upsert favorite under 64-bit advisory lock
create or replace function public.raaga_upsert_favorite(
  p_song_id text,
  p_name text,
  p_language text,
  p_duration integer,
  p_album_name text,
  p_album_id text,
  p_artists text,
  p_artwork text,
  p_force_restore boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_has_tombstone boolean;
  v_now timestamptz;
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_uid::text || ':' || p_song_id, 0)
  );
  v_now := pg_catalog.clock_timestamp();

  if p_force_restore then
    delete from public.user_favorite_tombstones
    where user_id = v_uid and song_id = p_song_id;
  else
    select exists (
      select 1 from public.user_favorite_tombstones
      where user_id = v_uid and song_id = p_song_id
    ) into v_has_tombstone;

    if v_has_tombstone then
      return false;
    end if;
  end if;

  insert into public.user_favorites (
    user_id, song_id, name, language, duration, album_name, album_id, artists, artwork, updated_at
  ) values (
    v_uid, p_song_id, p_name, coalesce(p_language, 'Unknown'), p_duration,
    coalesce(p_album_name, 'Single'), p_album_id, coalesce(p_artists, 'Unknown artist'),
    coalesce(p_artwork, ''), v_now
  )
  on conflict (user_id, song_id) do update set
    name = excluded.name,
    language = excluded.language,
    duration = excluded.duration,
    album_name = excluded.album_name,
    album_id = excluded.album_id,
    artists = excluded.artists,
    artwork = excluded.artwork,
    updated_at = v_now;

  return true;
end;
$$;

-- 8. Least-privilege function permissions
revoke all on function public.raaga_delete_favorite(text) from public, anon;
grant execute on function public.raaga_delete_favorite(text) to authenticated;

revoke all on function public.raaga_upsert_favorite(text, text, text, integer, text, text, text, text, boolean) from public, anon;
grant execute on function public.raaga_upsert_favorite(text, text, text, integer, text, text, text, text, boolean) to authenticated;
