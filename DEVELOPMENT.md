# Development Guide and Status

Last updated: 2026-12-11

## Current state

- Existing Expo/React Native project retained; no architecture rewrite.
- App display name: **Cotton Collection**.
- Android package: `com.kapus.farmcollection`.
- Expo app version: `1.0.0`; Android version code: `1` (set by user request on 2026-12-11).
- SQLite is the operational local database and the app is designed to remain usable offline.
- Yesni creation, farm/date selection, and reports are implemented in source.
- Supabase workspace, auth, outbox sync, Realtime refresh, and local historical-data bootstrap are implemented in source; authenticated two-device behavior has not been independently verified here.
- Last source checks before the 2026-12-11 config-only changes: `npm run typecheck` passed and `npm test` passed with 39 tests. Android JS export passed after rerunning with normal Windows temp-folder access.
- No APK was produced for the December 2026 source changes. Earlier EAS build quota was exhausted in November, and the attempted local Gradle build stopped during SDK/NDK installation. Retry a build after Android tools finish installing or EAS quota is available.
- Current checkout has local changes prepared for Git, but no GitHub remote is configured. The user supplied `https://github.com/vinodvitekar65/my_repo.git` and requested a repository rename; publishing/renaming is pending GitHub destination/authentication setup.

## Architecture

```text
Expo Router screens (app/)
        ↓
Feature repositories (src/features/)
        ↓
SQLite local database (src/db/) ── sync outbox ── Supabase PostgreSQL
        ↑                                         ↓
Analytics/report domain rules (src/domain/) ← Realtime-triggered pull
```

- `app/`: route components and bottom-tab navigation.
- `src/features/`: repositories and feature-specific data access.
- `src/domain/`: calculations and pure business rules.
- `src/db/`: SQLite schema, safe migrations, database lifecycle, backup/restore.
- `src/services/supabase.ts`: public-key Supabase client and auth persistence.
- `src/i18n/resources.ts`: English, Marathi, and Hindi labels.
- `supabase/migrations/`: PostgreSQL tables, constraints, RLS, workspace RPCs, and Realtime publication.
- `tests/`: Node tests for business rules and migration/schema contracts.

## Local data model and integrity

- Every farm owns independent seasons, Yesnis, collection days, entries, rates, labour assignments, and payment records.
- A labourer can be assigned to multiple farms; their balances are calculated per farm from ledger rows.
- Cotton is stored as integer grams and currency as integer paise.
- Each collection entry stores its rate/earnings snapshot. Changing a default rate does not rewrite earlier records.
- Collection days can include unassigned cotton; this is counted in farm production but not labour earnings.
- Payments and payment allocations are guarded as posted ledger records. Corrections use reversals. Outstanding balances are derived from earnings, payments, and allocations rather than manually stored totals.
- Deleting a farm is archival so financial history remains available.

### SQLite schema and migrations

- SQLite database filename: `kapus-collection.db`.
- Current schema version: 5 (`src/db/schema.ts`).
- `src/db/database.ts` opens the database, enables foreign keys, applies versioned migrations, and clears a rejected open promise so Retry can attempt initialization again.
- `src/db/yesniMigration.ts` backfills historical collection days into farm/season-scoped legacy Yesnis without changing collection dates, weights, rates, earnings, or payments.
- Local sync changes are tracked in `sync_metadata`; user settings and sync markers are stored in `app_settings`.
- Backup and restore operate on the SQLite database and validate integrity/foreign-key consistency. Separate image files are not included.

### Yesni workflow

- Yesni numbers are generated per farm.
- The collection form filters Yesnis by the selected farm and collection date and links saved collection days to the selected Yesni.
- The Yesni report shows date totals, labourer KG and earnings, Yesni totals, and overall farm totals.
- Historical records without a Yesni link are assigned to a historical group by migration; their financial values are preserved.

## Supabase workspace and sync

Apply the following SQL files in sequence:

1. `supabase/migrations/0001_initial_schema.sql` — relational cloud model, financial integrity functions, and baseline RLS.
2. `supabase/migrations/0002_sync_support.sql` — updated timestamps, role-aware policies, and payment/collection guards.
3. `supabase/migrations/0003_shared_workspace.sql` — workspaces, memberships, hashed invite codes, create/join RPCs, workspace/farm access policies, Yesnis schema/backfill, and Realtime publication.

The client expects `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`. Only the public anon/publishable key belongs in the mobile app. Never include the service-role key in app config or the APK.

### Sync path

1. Feature repositories save to SQLite first and enqueue a stable entity ID in `sync_metadata`.
2. Sync resolves the signed-in account's workspace, uploads pending/failed rows in dependency order, and continues after individual row failures.
3. A remote pull downloads authorized workspace records and updates local rows when the cloud timestamp is newer.
4. Realtime changes, app resume, network recovery, and a periodic foreground retry request sync; channels/timers are cleaned up with the app lifecycle.
5. A one-time per-workspace bootstrap queues existing farms, labourers, seasons, assignments, rates, Yesnis, collection days/entries, payments, and allocations. Queue conflict constraints make it idempotent. Legacy non-UUID Yesni IDs are normalized transactionally before upload and collection-day references follow the new ID.
6. Failed uploads remain in the outbox and their structured server errors are stored for display. Local records are retained if sync fails.

### Cloud verification status

- Supabase public configuration was available locally and in the EAS preview environment during prior builds.
- Workspace screen/RPC and migration code are present. The user previously reported applying SQL, but this workspace has no authenticated DB admin connection to inspect the live schema.
- No automated test here proves a signed-in user can create/join a workspace under the current live RLS policies.
- Same-account discovery, separate-account join, full legacy-data bootstrap, two-phone Realtime delivery, offline recovery, and race/conflict behavior still require end-to-end device validation.
- Sync conflict resolution is limited: timestamp comparison handles ordinary updates; conflicting unique farm/day or farm/labourer/day rows are retained as failed items, not automatically merged.

## UI and feature status

| Area | Source status | Verification limits |
| --- | --- | --- |
| Farms, seasons, farm switching/archive | Implemented | Domain/schema tests; no full UI device test here |
| Collection, rates, assigned/unassigned cotton | Implemented | Business rules and schema tests |
| Yesni creation/numbering/selector/reports | Implemented | Migration and aggregation tests; not tested on two phones |
| Labour profiles and daily ledger | Implemented | Business logic tests; visual interaction not device-tested here |
| Earnings, partial payments, reversals | Implemented | Payment allocation and integrity tests |
| Dashboard and analytics | Implemented | Farm isolation and aggregate query tests; flicker fix not verified on a physical device |
| PDF/Excel reports | Implemented | Workbook/report tests; Android sharing not device-tested here |
| English/Marathi/Hindi | Implemented | Translation resources present; all device layouts not manually inspected |
| Local backup/restore | Implemented | Backup codec/integrity checks; physical restore not tested here |
| Supabase auth/workspace | Implemented in source | Live authenticated flow not independently verified |
| Outbox/offline/realtime sync | Implemented in source | Unit/contract checks only; physical network/realtime test pending |
| Android APK | Build configuration exists | No APK built for the current versionCode 1/name changes |

## Build and setup

### Development

```powershell
npm install
npx expo start
```

### Android local APK

Install Android Studio with SDK Platform, Platform Tools, Build Tools, Command-line Tools, the required NDK, and JDK 17. An emulator is optional.

```powershell
npx expo prebuild --platform android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
cd android
.\gradlew.bat :app:assembleRelease
```

Expected APK location: `android/app/build/outputs/apk/release/app-release.apk`.

The generated native directory is ignored by Git. The current generated Gradle config uses the debug signing config for the release variant, so it will not update an EAS-signed installation. For data-preserving updates, configure signing with the same EAS keystore. The Android version code is 1 by request; installing it over a later version code is rejected by Android. Uninstalling first may erase that device's SQLite data, so export a local backup before changing installations.

### EAS APK

`eas.json` profile `preview` uses Android `buildType: apk`. Build after `npx eas-cli login`; the EAS account must have build quota. Set the two public Supabase variables in the EAS `preview` environment if cloud sync is needed in the APK.

## Verification

Run:

```powershell
npm run typecheck
npm test
npx expo install --check
npx expo export --platform android
```

Last recorded source verification before the app label/version code edit: TypeScript passed and all 39 tests passed. Android JS/Hermes export passed when allowed normal Windows temporary-folder access. EAS rejected the subsequent APK build because the account had exhausted monthly Android build quota. A later local Gradle attempt downloaded Gradle, but native SDK/NDK installation stalled; it was stopped before APK compilation. No current APK path should be presented as a build of this source.

## GitHub publishing status

- Local branch: `master`.
- User supplied `https://github.com/vinodvitekar65/my_repo.git`. The GitHub repository currently exists, is public, and has a `main` branch with one initial README commit.
- The local project history and remote's README-only history are distinct; preserve the remote initial commit by merging the histories before pushing project files to `main`.
- Current project edits have been staged locally. `.env`, `credentials.json`, signing keys, `android/`, `dist/`, and `.idea/` are ignored.
- User asked to rename the GitHub repository; the requested name is assumed to be `cotton-collection`, matching the app label. GitHub rename and push are not yet complete. The Git author email is configured, but the local name remains the placeholder `Your Name`; use the GitHub profile name `Vinod Vitekar` when creating the upload commit.

## Test inventory

`npm test` currently reports 39 tests covering:

- Farm-scoped analytics, daily series, reports, and payment balances.
- Integer weight/money conversion, rates, earnings, seasons, and payment allocations.
- SQLite schema/migration compatibility and historical Yesni preservation.
- Yesni farm isolation, numbering, and labourer totals.
- Payment over-balance, immutability, reversal, and allocation constraints.
- Workspace SQL/RLS migration contract and Realtime publication declaration.
- Sync ordering, detailed error formatting, timestamp conflict selection, and bootstrap record selection.
- Local backup parser and Excel workbook output.

No claim of physical-device, live Supabase, or two-device verification is made by these tests.
