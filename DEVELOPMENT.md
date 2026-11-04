# Development status

## Architecture

- Expo SDK 58, React Native, TypeScript, and Expo Router.
- Feature routes live under `app/`; reusable screens and controls live under `src/components/`.
- `src/domain/` holds business rules; `src/db/` owns SQLite schema, migrations, and repositories.
- SQLite is the offline source of truth. Monetary values use integer paise and weights use integer grams.
- `supabase/migrations/` holds the PostgreSQL schema and row-level security policies. The mobile app will use only the public anon key; service-role access stays server-side.
- Cloud writes will be driven by the local `sync_metadata` outbox, with stable UUIDs and idempotent upserts.
- i18next resources are in `src/i18n/`; language choice is device-persisted and database values are language-neutral.

## Phase tracker

| Phase | Status | Scope |
| --- | --- | --- |
| 1. Foundation | Complete | Expo setup, routes, theme, SQLite schema, language persistence, documentation |
| 2. Farms, seasons, labourers | Complete | Farm CRUD and switching, safe archival, season selection, labourer CRUD, multi-farm assignment |
| 3. Collection and rates | Complete | Daily entries, unassigned cotton, decimal weights, historical rate snapshots, full history |
| 4. Earnings and payments | Complete | Derived balances, partial payments, immutable transactions, reversals, PDF receipts |
| 5. Dashboard and reports | Complete | Farm-scoped and All Farms analytics, date/season filters, PDF and Excel exports |
| 6. Offline sync and backup | In progress | Secure auth, idempotent outbox sync, timestamp conflict checks, backup and restore |
| 7. Release hardening | In progress | Business logic tests and Android bundle verification; EAS APK and device validation remain |

## Delivered so far

- Expo Router TypeScript application based on Expo SDK 58 with five bottom-navigation destinations.
- English, Marathi, and Hindi interface resources with device-persisted language selection.
- SQLite v1 relational schema, integer gram/paise values, composite farm foreign keys, immutable payment rows, and a sync outbox.
- Supabase PostgreSQL migration mirroring the domain entities, enabling RLS, and preventing payment mutation.
- Local farm creation, editing, active/inactive status, switching, and safe archival with confirmation.
- Farm-specific cotton seasons with date validation and active-season selection.
- Labourer registration/editing, persistent local profile photos, farm-specific status, multi-farm assignment, and rate overrides.
- Collection entry by day with assigned and unassigned cotton, historical rate snapshots, worker rate overrides, decimal weights, entry editing, and a farm-scoped collection history.
- Partial payments, oldest-first collection allocation, outstanding balances derived from actual earnings and the immutable transaction ledger, reversals, and shareable PDF receipts.
- Farm-specific and explicit All Farms dashboard totals, collection trends, top labourers, recent days, date and season-filtered analytics, and daily/weekly/monthly/farm/labourer/payment/pending/season reports with PDF and Excel sharing.
- Thirty automated tests covering collection and payment calculations, farm isolation, schema constraints, analytics SQL, report balances, archival, transaction immutability, sync ordering, and backup file handling.
- Supabase email/password session setup with SecureStore-backed tokens, an automatic network reconnect sync hook, an idempotent local outbox uploader, paged cloud download, and updated-at conflict checks.
- SQLite v1→v3 migrations preserve existing rows while adding sync timestamps and stricter payment-allocation guards.
- Supabase migration 0002 adds update timestamps, role-aware write RLS, and concurrency-safe payment and collection guards.

## Known issues and next work

- Supabase email/password authentication and sync are implemented. Live cloud round trips still require project credentials and have not been verified in this workspace. Do not configure a service-role key in the mobile app.
- Cloud RLS policies and schema require a Supabase migration review before deploying to a real project.
- Labourer photos are stored on-device; cloud image backup will be added with sync.
- Cloud sync code requires project URL/anon-key environment values and both Supabase migrations; no credentials are present in this workspace, so live cloud round trips remain unverified.
- A sync conflict that hits a unique farm/date or farm/worker/day key is retained as a failed queue item for review rather than merged automatically; local records remain intact.
- Local database export and integrity-checked restore are implemented. Photo files remain stored on-device and are not included in the database backup.
- PIN lock, currency/unit customization, and an in-app conflict review/merge workflow remain unimplemented.
- First-run language selection and persistent Settings language changes are implemented.

## Verification

- `npm run typecheck` — passing.
- `npm test` — 30 passing domain, SQLite schema, analytics SQL, report, Excel workbook, sync ordering, and backup format tests.
- `npx expo install --check` — compatible with the local Expo SDK 58 dependency map.
- `npx expo export --platform android` — passing Android JS/Hermes export (requires permission for temporary Hermes output on this Windows host).
