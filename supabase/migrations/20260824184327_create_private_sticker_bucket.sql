-- Keep gated sticker downloads outside the web application's public asset tree.
-- Only the server-side Supabase secret can upload or sign objects in this bucket;
-- browser roles intentionally receive no storage.objects policies.
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'sticker-downloads',
  'sticker-downloads',
  false,
  31457280,
  array['application/pdf']::text[]
)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
