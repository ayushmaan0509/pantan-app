-- File storage (ADR-0009 §8, §12): buckets, and who may upload what, how big and how often.
--
-- Free-plan Storage is 1 GB in total, so every upload is capped: bucket size and type limits,
-- uploads per user per day, and files per user in total. Only an ACTIVE user can upload, and
-- only into their own folder: <bucket>/<uid>/<file>. Catalogue PDFs and banners are uploaded by
-- the admin portal with the service role, which these policies don't apply to.
--
-- Skipped where there is no Storage (the PGlite tests stub the bits they need).

insert into app.settings (key, value, note) values
  ('upload_caps', '{
     "avatars":  {"perDay": 3, "total": 10},
     "invoices": {"perDay": 5, "total": 60},
     "issues":   {"perDay": 3, "total": 30}
   }', 'Uploads per user per day and in total, per bucket (ADR-0009 §12)');

-- Called from the upload policy below. Policies run as the API role, which can't read app.*,
-- so this is the one app function that role may execute; the HTTP API still can't reach it,
-- because the app schema isn't exposed.
create function app.storage_upload_allowed(p_bucket text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_caps jsonb := (select value -> p_bucket from app.settings where key = 'upload_caps');
  v_today integer;
  v_total integer;
begin
  select role into v_role from app.profiles where uid = v_uid and status = 'ACTIVE';
  if v_role is null or v_caps is null then
    return false;
  end if;
  if p_bucket = 'invoices' and v_role <> 'DISTRIBUTOR' then
    return false;
  end if;
  select count(*) filter (where o.created_at > now() - interval '1 day'), count(*)
  into v_today, v_total
  from storage.objects o
  where o.bucket_id = p_bucket and split_part(o.name, '/', 1) = v_uid::text;
  return v_today < (v_caps ->> 'perDay')::integer and v_total < (v_caps ->> 'total')::integer;
end $$;

do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
    ('avatars',   'avatars',   false, 1048576,  '{image/jpeg,image/png,image/webp}'),
    ('invoices',  'invoices',  false, 2097152,  '{application/pdf,image/jpeg,image/png}'),
    ('issues',    'issues',    false, 1048576,  '{image/jpeg,image/png,image/webp}'),
    ('catalogue', 'catalogue', true,  20971520, '{application/pdf,image/jpeg,image/png,image/webp}')
  on conflict (id) do update set
    public = excluded.public, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

  grant usage on schema app to authenticated;
  grant execute on function app.storage_upload_allowed(text) to authenticated;

  create policy "pantan: read own files" on storage.objects
    for select to authenticated
    using (bucket_id in ('avatars', 'invoices', 'issues')
           and split_part(name, '/', 1) = (select auth.uid()::text));

  create policy "pantan: upload own files, capped" on storage.objects
    for insert to authenticated
    with check (bucket_id in ('avatars', 'invoices', 'issues')
                and split_part(name, '/', 1) = (select auth.uid()::text)
                and array_length(string_to_array(name, '/'), 1) = 2
                and app.storage_upload_allowed(bucket_id));

  -- Replacing a profile photo deletes the old one.
  create policy "pantan: delete own avatar" on storage.objects
    for delete to authenticated
    using (bucket_id = 'avatars' and split_part(name, '/', 1) = (select auth.uid()::text));
end $$;
