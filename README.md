# hellocrawler.world

The launch outpost for `hellocrawler.world`: an unofficial, noncommercial, fan-powered community concept for *Dungeon Crawler Carl* readers.

The MVP includes the scrambled opening clock, free sticker claim, optional double-opt-in opening notice, anonymous feature vote, results, and a hidden future-volunteer interest level. It does not include accounts, feeds, comments, fan uploads, analytics, advertising, commerce, or newsletters.

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev
```

Without Supabase credentials, the visual experience and browser validation work locally, but real submissions return a safe service-unavailable message.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `SUPABASE_URL` | Production | Server-only Supabase project URL |
| `SUPABASE_SECRET_KEY` | Production | Server-only `sb_secret_...` key; never expose as `NEXT_PUBLIC_` |
| `SUBMISSION_HASH_SECRET` | Production | At least 32 random characters used to HMAC normalized email addresses |
| `WAITLIST_ALLOWED_ORIGINS` | Recommended | Comma-separated extra trusted origins; canonical and forwarded request origins are already accepted |
| `NOTICE_SITE_URL` | Production | Canonical public origin used in verification, download, removal, and launch links |
| `NOTICE_FROM_EMAIL` | Production | Resend sender on the verified `notify.hellocrawler.world` subdomain |
| `NOTICE_REPLY_TO` | Production | Public project mailbox for replies |
| `RESEND_API_KEY` | Production | Sensitive, sending-only Resend key restricted to the notice domain |
| `EMAIL_WORKER_SECRET` | Production | Sensitive shared credential for the private Supabase Cron worker route |
| `LAUNCH_AT` | Launch only | ISO timestamp; leave unset until the real launch moment is locked |

The countdown is intentionally scrambled every five seconds and is not a launch date.

## Database

The migrations create separate sticker-claim, anonymous-vote, and volunteer-interest tables plus a private `sticker-downloads` Storage bucket. Every table has RLS enabled and forced. Browser roles receive no table privileges and cannot execute submission functions; only the server-side `service_role` can use the validated database functions. Supabase Cron invokes the private notice worker every five minutes; without `LAUNCH_AT`, the worker performs cleanup but cannot send a launch notice.

```bash
npx supabase start
npx supabase db reset
```

## Sticker delivery

The sticker PDF is never stored under `public/`. A permanent claim token is validated by the server,
then exchanged for a 60-second, forced-download Supabase Storage URL. The bucket is private and has
no browser-facing object policies.

The canonical source file is kept outside Git at
`docs/private/assets/stickers/hello-crawler-stickers.pdf`. After intentionally replacing that file,
update the checksum-locked object name and constants together, then upload it with server credentials:

```bash
npm run upload:stickers -- /absolute/path/to/hello-crawler-stickers.pdf
```

## Verification

```bash
npm run verify
```

`check:repo` fails if gated downloads, private planning folders, local environment files,
design-source files, private-key material, or high-confidence production secrets enter the commit
set. CI repeats the repository check, lint, typecheck, tests, and production build on every push and
pull request.

## Security boundary

- Browser roles have no access to captured emails or votes; only the server-side Supabase secret can call the constrained database functions.
- The sticker bucket is private. Valid permanent claim tokens produce only short-lived signed download URLs, and failures remain closed.
- Submission endpoints accept same-origin JSON only, cap bodies at 4 KiB, validate every field,
  use honeypots, throttle bursts in memory, and return non-cacheable generic errors.
- Claims without launch-notice consent store only a keyed email hash, not the raw email. Unverified
  notice requests erase raw addresses after seven days. Verified addresses have an 18-month safety
  cap until a launch is configured, then erase automatically 90 days after launch. Volunteer
  interests expire after 12 months.
- Verification links require an explicit POST confirmation so automated email scanners cannot opt a
  person in. Every notice includes an immediate removal path; removal erases the raw address while
  preserving the anonymous claim receipt.
- Production responses include a restrictive Content Security Policy and clickjacking, MIME,
  permissions, referrer, cross-origin, and HTTPS hardening headers.
- The in-memory throttle is defense in depth, not distributed abuse protection. Production hosting
  should also apply provider-level rate limiting or a challenge to `/api/*` as traffic grows.

## Project status

Hello Crawler is an original, community-built fan project. It is not affiliated with or endorsed by Matt Dinniman, his publishers, Audible, or other rights holders. The repository contains no official artwork, book text, or audio.
