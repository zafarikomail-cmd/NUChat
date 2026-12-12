-- Only the student who uploaded a poster can delete or change it.
-- Run once in Supabase > SQL Editor. It is safe to run again.
-- "restrictive" rules apply on top of every other rule, so an older, looser rule cannot get around them.

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.event_posts'::regclass) then
    raise exception 'Row Level Security is OFF on event_posts. Stop here and send your Explorer SQL.';
  end if;
end $$;

-- The poster rows
drop policy if exists "owner may delete poster" on public.event_posts;
create policy "owner may delete poster" on public.event_posts
  for delete to authenticated using (author = auth.uid());

drop policy if exists "only owner deletes poster" on public.event_posts;
create policy "only owner deletes poster" on public.event_posts
  as restrictive for delete using (author = auth.uid());

drop policy if exists "only owner changes poster" on public.event_posts;
create policy "only owner changes poster" on public.event_posts
  as restrictive for update using (author = auth.uid()) with check (author = auth.uid());

-- The picture files (stored as <user id>/<file name> in the "events" bucket)
drop policy if exists "owner may delete event picture" on storage.objects;
create policy "owner may delete event picture" on storage.objects
  for delete to authenticated
  using (bucket_id = 'events' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "only owner deletes event picture" on storage.objects;
create policy "only owner deletes event picture" on storage.objects
  as restrictive for delete
  using (bucket_id <> 'events' or (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "only owner changes event picture" on storage.objects;
create policy "only owner changes event picture" on storage.objects
  as restrictive for update
  using (bucket_id <> 'events' or (storage.foldername(name))[1] = auth.uid()::text);
