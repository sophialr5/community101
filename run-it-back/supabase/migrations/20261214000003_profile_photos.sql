-- Profile photos live in a private Storage bucket. There are no public links:
-- the app asks for a signed link that lasts an hour, and Storage only signs
-- one if these rules let the person see the photo.
--
-- Files are named "<profile id>/<random>.jpg", so the folder says whose photo
-- it is. The app re-encodes every upload as a small JPEG with no location data.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-photos', 'profile-photos', false, 1048576, array['image/jpeg'])
on conflict (id) do nothing;

-- A profile can only point at a photo in its own folder.
alter table public.profiles
  add constraint photo_in_own_folder
  check (photo_path is null or photo_path like id::text || '/%');

-- Whose folder an object is in, or null if the name isn't "<uuid>/...".
create or replace function private.photo_owner(p_name text)
returns uuid
language sql immutable
set search_path = ''
as $$
  select case
    when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
    then split_part(p_name, '/', 1)::uuid
  end;
$$;

create policy "upload photos to your own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'profile-photos' and private.photo_owner(name) = auth.uid());

create policy "delete photos in your own folder" on storage.objects
  for delete to authenticated
  using (bucket_id = 'profile-photos' and private.photo_owner(name) = auth.uid());

-- Same rule as profiles: yourself, or someone you were checked in with, unless
-- either of you blocked the other.
create policy "see photos of profiles you can see" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'profile-photos'
    and coalesce(private.can_see_profile(private.photo_owner(name)), false)
  );
