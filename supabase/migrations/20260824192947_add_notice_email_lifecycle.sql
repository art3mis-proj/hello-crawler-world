create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

alter table public.sticker_claims
  drop constraint if exists sticker_claims_notice_state;

alter table public.sticker_claims
  add column if not exists verification_token_hash text,
  add column if not exists verification_expires_at timestamptz,
  add column if not exists verification_sent_at timestamptz,
  add column if not exists verification_message_id text,
  add column if not exists verified_at timestamptz,
  add column if not exists launch_notice_claimed_at timestamptz,
  add column if not exists launch_notice_sent_at timestamptz,
  add column if not exists launch_notice_message_id text,
  add column if not exists notice_delivery_attempts integer not null default 0;

-- These legacy rows never received a verification message, so retaining their
-- raw addresses cannot lead to valid consent. Keep the anonymous claim receipt.
update public.sticker_claims
set
  email = null,
  wants_launch_notice = false,
  notice_status = 'expired',
  retention_expires_at = null,
  updated_at = now()
where notice_status = 'pending_verification';

alter table public.sticker_claims
  add constraint sticker_claims_verification_token_hash_format check (
    verification_token_hash is null or verification_token_hash ~ '^[0-9a-f]{64}$'
  ),
  add constraint sticker_claims_notice_delivery_attempts_nonnegative check (
    notice_delivery_attempts >= 0
  ),
  add constraint sticker_claims_notice_state check (
    (
      wants_launch_notice and
      email is not null and
      notice_status in ('pending_verification', 'verified', 'sending', 'sent')
    ) or (
      not wants_launch_notice and
      email is null and
      notice_status in ('not_requested', 'unsubscribed', 'expired')
    )
  );

create unique index if not exists sticker_claims_verification_token_hash_unique
  on public.sticker_claims (verification_token_hash)
  where verification_token_hash is not null;

comment on column public.sticker_claims.verification_expires_at is
  'Unverified notice consent and its raw email expire seven days after the latest request.';
comment on column public.sticker_claims.retention_expires_at is
  'Verified notice email is erased at launch plus 90 days, with an 18-month safety cap before launch is configured.';

create or replace function public.claim_sticker_v2(
  p_email_hash text,
  p_email text,
  p_wants_launch_notice boolean,
  p_download_token_hash text,
  p_verification_token_hash text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  claim_id uuid;
begin
  if p_email_hash !~ '^[0-9a-f]{64}$' or p_download_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid claim fingerprint';
  end if;

  if p_wants_launch_notice then
    if p_email is null or p_email <> lower(btrim(p_email)) or char_length(p_email) not between 3 and 254 or
      p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or
      p_verification_token_hash !~ '^[0-9a-f]{64}$' then
      raise exception 'Invalid notice request';
    end if;
  elsif p_email is not null or p_verification_token_hash is not null then
    raise exception 'Notice data must be omitted without consent';
  end if;

  insert into public.sticker_claims (
    email_hash,
    email,
    wants_launch_notice,
    notice_status,
    download_token_hash,
    verification_token_hash,
    verification_expires_at,
    retention_expires_at,
    notice_delivery_attempts
  ) values (
    p_email_hash,
    case when p_wants_launch_notice then p_email else null end,
    p_wants_launch_notice,
    case when p_wants_launch_notice then 'pending_verification' else 'not_requested' end,
    p_download_token_hash,
    case when p_wants_launch_notice then p_verification_token_hash else null end,
    case when p_wants_launch_notice then now() + interval '7 days' else null end,
    case when p_wants_launch_notice then now() + interval '7 days' else null end,
    0
  )
  on conflict (email_hash) do update set
    email = excluded.email,
    wants_launch_notice = excluded.wants_launch_notice,
    notice_status = excluded.notice_status,
    download_token_hash = excluded.download_token_hash,
    verification_token_hash = excluded.verification_token_hash,
    verification_expires_at = excluded.verification_expires_at,
    verification_sent_at = null,
    verification_message_id = null,
    verified_at = null,
    launch_notice_claimed_at = null,
    launch_notice_sent_at = null,
    launch_notice_message_id = null,
    notice_delivery_attempts = 0,
    retention_expires_at = excluded.retention_expires_at,
    claim_count = public.sticker_claims.claim_count + 1,
    updated_at = now()
  returning public.sticker_claims.id into claim_id;

  return claim_id;
end;
$$;

create or replace function public.record_notice_verification_sent(
  p_claim_id uuid,
  p_message_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  update public.sticker_claims
  set
    verification_sent_at = now(),
    verification_message_id = left(p_message_id, 255),
    notice_delivery_attempts = notice_delivery_attempts + 1,
    updated_at = now()
  where id = p_claim_id
    and notice_status = 'pending_verification'
    and verification_expires_at > now();

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

create or replace function public.verify_launch_notice(p_verification_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  if p_verification_token_hash !~ '^[0-9a-f]{64}$' then return false; end if;

  update public.sticker_claims
  set
    notice_status = 'verified',
    verification_token_hash = null,
    verification_expires_at = null,
    verified_at = now(),
    retention_expires_at = now() + interval '18 months',
    updated_at = now()
  where verification_token_hash = p_verification_token_hash
    and notice_status = 'pending_verification'
    and verification_sent_at is not null
    and verification_expires_at > now();

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

create or replace function public.unsubscribe_launch_notice(p_claim_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  update public.sticker_claims
  set
    email = null,
    wants_launch_notice = false,
    notice_status = 'unsubscribed',
    verification_token_hash = null,
    verification_expires_at = null,
    retention_expires_at = null,
    launch_notice_claimed_at = null,
    updated_at = now()
  where id = p_claim_id;

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

create or replace function public.claim_due_launch_notices(
  p_launch_at timestamptz,
  p_limit integer default 20
)
returns table (claim_id uuid, email_address text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  sent_today integer;
  available integer;
begin
  if p_launch_at is null or now() < p_launch_at - interval '24 hours' or now() >= p_launch_at then
    return;
  end if;

  select
    count(*) filter (where verification_sent_at >= date_trunc('day', now())) +
    count(*) filter (where launch_notice_sent_at >= date_trunc('day', now()))
  into sent_today
  from public.sticker_claims;

  available := greatest(0, least(greatest(p_limit, 0), 90 - sent_today));
  if available = 0 then return; end if;

  return query
  with candidates as (
    select s.id
    from public.sticker_claims as s
    where s.notice_status = 'verified'
      and s.wants_launch_notice
      and s.email is not null
      and s.launch_notice_sent_at is null
      and (s.launch_notice_claimed_at is null or s.launch_notice_claimed_at < now() - interval '15 minutes')
    order by s.verified_at, s.id
    for update skip locked
    limit available
  )
  update public.sticker_claims as s
  set
    notice_status = 'sending',
    launch_notice_claimed_at = now(),
    notice_delivery_attempts = s.notice_delivery_attempts + 1,
    retention_expires_at = p_launch_at + interval '90 days',
    updated_at = now()
  from candidates as c
  where s.id = c.id
  returning s.id, s.email;
end;
$$;

create or replace function public.mark_launch_notice_sent(
  p_claim_id uuid,
  p_message_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  update public.sticker_claims
  set
    notice_status = 'sent',
    launch_notice_sent_at = now(),
    launch_notice_message_id = left(p_message_id, 255),
    launch_notice_claimed_at = null,
    updated_at = now()
  where id = p_claim_id and notice_status = 'sending';

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

create or replace function public.release_launch_notice(p_claim_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  update public.sticker_claims
  set
    notice_status = 'verified',
    launch_notice_claimed_at = null,
    updated_at = now()
  where id = p_claim_id and notice_status = 'sending';

  get diagnostics updated_rows = row_count;
  return updated_rows = 1;
end;
$$;

create or replace function public.cleanup_expired_notice_data()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  updated_rows integer;
begin
  update public.sticker_claims
  set
    email = null,
    wants_launch_notice = false,
    notice_status = 'expired',
    verification_token_hash = null,
    verification_expires_at = null,
    retention_expires_at = null,
    launch_notice_claimed_at = null,
    updated_at = now()
  where wants_launch_notice and (
    (notice_status = 'pending_verification' and verification_expires_at <= now()) or
    (retention_expires_at is not null and retention_expires_at <= now())
  );

  get diagnostics updated_rows = row_count;
  return updated_rows;
end;
$$;

revoke all on function public.claim_sticker_v2(text, text, boolean, text, text) from public, anon, authenticated;
revoke all on function public.record_notice_verification_sent(uuid, text) from public, anon, authenticated;
revoke all on function public.verify_launch_notice(text) from public, anon, authenticated;
revoke all on function public.unsubscribe_launch_notice(uuid) from public, anon, authenticated;
revoke all on function public.claim_due_launch_notices(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.mark_launch_notice_sent(uuid, text) from public, anon, authenticated;
revoke all on function public.release_launch_notice(uuid) from public, anon, authenticated;
revoke all on function public.cleanup_expired_notice_data() from public, anon, authenticated;

grant execute on function public.claim_sticker_v2(text, text, boolean, text, text) to service_role;
grant execute on function public.record_notice_verification_sent(uuid, text) to service_role;
grant execute on function public.verify_launch_notice(text) to service_role;
grant execute on function public.unsubscribe_launch_notice(uuid) to service_role;
grant execute on function public.claim_due_launch_notices(timestamptz, integer) to service_role;
grant execute on function public.mark_launch_notice_sent(uuid, text) to service_role;
grant execute on function public.release_launch_notice(uuid) to service_role;
grant execute on function public.cleanup_expired_notice_data() to service_role;

create schema if not exists internal;
revoke all on schema internal from public, anon, authenticated;

create or replace function internal.invoke_email_worker()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  site_url text;
  worker_secret text;
begin
  select decrypted_secret into site_url
  from vault.decrypted_secrets
  where name = 'hello_crawler_site_url';

  select decrypted_secret into worker_secret
  from vault.decrypted_secrets
  where name = 'hello_crawler_email_worker_secret';

  if site_url is null or worker_secret is null then return null; end if;

  return net.http_post(
    url => rtrim(site_url, '/') || '/api/internal/email-worker',
    headers => jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || worker_secret
    ),
    body => jsonb_build_object('scheduled_at', now()),
    timeout_milliseconds => 30000
  );
end;
$$;

revoke all on function internal.invoke_email_worker() from public, anon, authenticated;

select cron.schedule(
  'hello-crawler-email-worker',
  '*/5 * * * *',
  'select internal.invoke_email_worker()'
);
