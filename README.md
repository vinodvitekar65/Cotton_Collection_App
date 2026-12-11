# Cotton Collection

An Android-first cotton farm collection and labour ledger for managing multiple farms, collection rounds (Yesnis), labour earnings, payments, reports, and optional shared cloud data.

## What it does

- Keeps separate farms, seasons, labour assignments, collection, earnings, and payments.
- Records daily cotton in kilograms, including cotton not assigned to a labourer.
- Saves the applicable rate with each entry so later rate changes do not recalculate history.
- Calculates labour earnings and balances from collection and payment records.
- Supports partial payments, payment history, and correction/reversal records.
- Groups collection days into farm-specific Yesnis and provides Yesni and labourer summaries.
- Shows farm dashboards, analytics, and shareable PDF/Excel reports.
- Supports English, Marathi, and Hindi.
- Stores operational data locally in SQLite so the core app works offline.
- Provides local database backup and restore.
- Offers optional Supabase account/workspace sharing, cloud sync, and Realtime refresh.

## Technology

- Expo SDK 58, React Native 0.88, TypeScript, Expo Router
- SQLite through `expo-sqlite`
- Supabase Auth, PostgreSQL, Row Level Security, and Realtime
- i18next / react-i18next
- React Native Paper, SVG, Lucide React Native
- Expo Print/Sharing and SheetJS for reports

## Project layout

```text
app/                       Expo Router screens and navigation
src/db/                    SQLite schema, database opening, migrations, backups
src/domain/                Business rules and pure calculations
src/features/              Farm, collection, labour, payment, and sync repositories
src/i18n/                  English, Marathi, and Hindi resources
src/services/              Supabase client and platform integrations
supabase/migrations/       PostgreSQL schema, RLS, workspace functions, Realtime setup
tests/                     Node-based business logic and migration contract tests
```

## Requirements

- Node.js compatible with Expo SDK 58
- npm
- For local Android builds: Android Studio, an Android SDK, Android Build Tools, NDK, and JDK 17
- For cloud sync: a Supabase project with the SQL migrations applied

An Android emulator is optional. It is not required to create an APK for physical phones.

## Run the app

```powershell
cd "D:\projects\Kapus App"
npm install
npx expo start
```

For an Android development build with the Android SDK installed:

```powershell
npx expo run:android
```

## Supabase configuration

Copy `.env.example` to `.env` and set the public client values:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_OR_PUBLISHABLE_KEY
```

Apply these SQL files in order in the Supabase SQL editor or with the Supabase CLI:

1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_sync_support.sql`
3. `supabase/migrations/0003_shared_workspace.sql`

The mobile app must use only the public anon/publishable key. Never put a Supabase service-role key in `.env`, app configuration, source control, or an Android build. The SQL migrations enable Row Level Security and workspace membership checks. Authenticated cloud sharing requires valid Supabase email/password accounts.

Workspace users can create a workspace and joining code or join one with a code. With the same account on both phones, the app discovers the account's existing workspace. Cloud records are scoped through farms and workspace membership. SQLite remains the local working database; account sync uploads queued changes and performs a remote pull. A one-time per-workspace bootstrap queues existing local records for upload. Realtime events request sync so the other active device can refresh.

**Cloud behavior has not been validated end to end on two physical phones.** Treat live synchronization, RLS, conflict handling, and Realtime as unverified until tested with the configured Supabase project and the updated APK.

## Local data and financial representation

- SQLite database: `kapus-collection.db` in the app's private storage.
- Cotton is stored as integer grams; money is stored as integer paise.
- Collection entries preserve their rate and earnings snapshots.
- Payment rows are treated as immutable; corrections use reversal transactions.
- Local backups contain the SQLite database and pending sync queue. Profile photo files are stored separately and are not embedded in the database backup.
- Do not clear app storage or uninstall the app when local-only records matter. Uninstalling normally removes that device's private SQLite database.

## Tests and checks

```powershell
npm run typecheck
npm test
npx expo install --check
npx expo export --platform android
```

The test suite covers business calculations, farm isolation, SQLite schema/migration contracts, Yesni aggregation, analytics/report queries, workbook generation, payment integrity, backup parsing, workspace migration contracts, and sync ordering/bootstrap data selection. These automated tests do not replace authenticated Supabase or two-device testing.

## Android APK

The EAS `preview` profile is configured to produce an APK. Build with EAS after authenticating and ensuring the account has build quota:

```powershell
npx eas-cli login
npx eas-cli build --platform android --profile preview
```

Local Android project generation/build:

```powershell
npx expo prebuild --platform android
cd android
.\gradlew.bat :app:assembleRelease
```

A release APK signed with a different key cannot update an existing installation. Keep the EAS Android keystore safe and configure local Gradle signing with that same key when an in-place update must preserve app storage. This repository ignores generated `android/`, keystores, `credentials.json`, `.env`, and build output.

Current app label is **Cotton Collection**, and `android.versionCode` is set to **1** at the user's request. Android rejects an in-place update whose version code is lower than the installed version; installing version 1 over a later build may require uninstalling first, which erases local app data. Back up important local data before any such reinstall.

## Current release state

- The source contains Yesni, workspace, sync, analytics/report refresh, and labourer profile functionality.
- The latest source passes TypeScript and 39 automated tests (see `DEVELOPMENT.md` for the latest verified commands and build status).
- A new APK containing the recent historical-data bootstrap and version/name changes has **not** been generated yet.
- No GitHub remote is configured in the current checkout. The requested repository URL is `https://github.com/vinodvitekar65/my_repo.git`; publish only after the repo rename/destination is verified.
