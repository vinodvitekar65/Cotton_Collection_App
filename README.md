# Kapus Collection

Offline-first Android app for cotton collection, farm records, labour earnings, and payments.

## Stack

Expo SDK 58 · React Native · TypeScript · Expo Router · SQLite · Supabase PostgreSQL · i18next

## Start

```sh
npm install
npx expo start
```

Use Expo Go or an Android development build. For a local Android run with an installed Android SDK, use `npm run android`.

## Current features

- Multiple independent farms, safe farm archival, cotton seasons, and multi-farm labourer assignments.
- Daily collection records in decimal kilograms, including unassigned cotton and worker-specific/date-specific/farm-default rate snapshots.
- Labour earnings, oldest-first partial payments, immutable payment records with reversal support, and PDF receipts.
- Farm-scoped dashboard, analytics filters, and reports that can be shared as PDF or Excel.
- Local SQLite backup export and integrity-checked restore from Settings.
- English, Marathi, and Hindi UI; local SQLite remains the primary data source.

## Configuration

Copy `.env.example` to `.env` and set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` to your Supabase project URL and public anon key. Apply `supabase/migrations/0001_initial_schema.sql` and `0002_sync_support.sql` in order before signing in. The app uses email/password auth and stores session tokens in Android secure storage. Never add a Supabase service-role key to the client app. Cloud sync is optional; all core records remain available locally when credentials are missing or the network is down. Local backup and restore are available under Settings. Database backups include records and pending sync metadata; profile photo files are stored separately on the device and are not included.

## Data model

The device database is initialized on startup from `src/db/schema.ts`. The first Supabase migration is in `supabase/migrations/0001_initial_schema.sql`. Weights are represented in integer grams and money in integer paise to avoid floating point accounting drift. See [DEVELOPMENT.md](./DEVELOPMENT.md) for phase status and known limitations.

## Checks

```sh
npm run typecheck
npm test
npx expo install --check
npx expo export --platform android
```

## Android production build

Add the two public Supabase environment values to the EAS environment if cloud sync is required in the build. Install EAS CLI, authenticate, configure the Expo project, then run `eas build --platform android --profile preview` for an installable APK. This workspace has not yet completed an EAS build; the local Android JS bundle export is the build verification currently available.
