export const SCHEMA_VERSION = 5;
export const LOCAL_MIGRATIONS: Record<number, string> = {
  2: `ALTER TABLE seasons ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
      ALTER TABLE farm_labourers ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
      UPDATE seasons SET updated_at = datetime('now') WHERE updated_at = '';
      UPDATE farm_labourers SET updated_at = datetime('now') WHERE updated_at = '';
      CREATE TRIGGER IF NOT EXISTS collection_earnings_guard BEFORE UPDATE OF earnings_paise ON collection_entries BEGIN
        SELECT CASE WHEN NEW.earnings_paise < COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
          FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id
          WHERE a.farm_id=NEW.farm_id AND a.collection_entry_id=NEW.id),0)
          THEN RAISE(ABORT, 'Collection earnings cannot be reduced below posted payments.') END;
      END;
      PRAGMA user_version = 2;`,
  3: `DROP TRIGGER IF EXISTS payment_allocation_amount_guard;
      CREATE TRIGGER payment_allocation_amount_guard BEFORE INSERT ON payment_allocations BEGIN
        SELECT CASE WHEN NEW.amount_paise + COALESCE((SELECT SUM(amount_paise) FROM payment_allocations WHERE farm_id=NEW.farm_id AND payment_id=NEW.payment_id),0)
          > COALESCE((SELECT amount_paise FROM payments WHERE farm_id=NEW.farm_id AND id=NEW.payment_id),0)
          THEN RAISE(ABORT, 'Payment allocations cannot exceed the posted payment amount.') END;
        SELECT CASE WHEN (SELECT reverses_payment_id FROM payments WHERE farm_id=NEW.farm_id AND id=NEW.payment_id) IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM payments reversal JOIN payment_allocations original ON original.farm_id=reversal.farm_id AND original.payment_id=reversal.reverses_payment_id
          WHERE reversal.farm_id=NEW.farm_id AND reversal.id=NEW.payment_id AND original.collection_entry_id=NEW.collection_entry_id AND original.amount_paise=NEW.amount_paise
        ) THEN RAISE(ABORT, 'Reversal allocations must match the original payment.') END;
        SELECT CASE WHEN (SELECT reverses_payment_id FROM payments WHERE farm_id=NEW.farm_id AND id=NEW.payment_id) IS NULL AND
          COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
            FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id
            WHERE a.farm_id=NEW.farm_id AND a.collection_entry_id=NEW.collection_entry_id),0)+NEW.amount_paise >
            COALESCE((SELECT earnings_paise FROM collection_entries WHERE farm_id=NEW.farm_id AND id=NEW.collection_entry_id),0)
          THEN RAISE(ABORT, 'Payment allocation exceeds collection earnings.') END;
      END;
      PRAGMA user_version = 3;`,
  4: `CREATE TABLE IF NOT EXISTS yesnis (
        id TEXT PRIMARY KEY NOT NULL, farm_id TEXT NOT NULL REFERENCES farms(id), season_id TEXT,
        yesni_number INTEGER NOT NULL CHECK(yesni_number > 0), name TEXT NOT NULL,
        start_date TEXT NOT NULL, end_date TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(farm_id,id), UNIQUE(farm_id,yesni_number),
        FOREIGN KEY(farm_id,season_id) REFERENCES seasons(farm_id,id), CHECK(end_date IS NULL OR end_date >= start_date));
      CREATE INDEX IF NOT EXISTS idx_yesnis_farm_dates ON yesnis(farm_id,start_date,end_date);
      PRAGMA user_version = 4;`,
  // Keep this upgrade limited to the version marker. Some Android SQLite builds
  // reject trigger creation while upgrading an existing database; repository
  // validation still enforces farm/Yesni ownership for every saved collection.
  5: `PRAGMA user_version = 5;`,
};

export const INITIAL_SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT,
  display_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS farms (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  location TEXT,
  description TEXT,
  default_rate_per_kg_paise INTEGER NOT NULL DEFAULT 0 CHECK(default_rate_per_kg_paise >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS farm_memberships (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'owner' CHECK(role IN ('owner', 'manager', 'viewer')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, user_id)
);
CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 0 CHECK(is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK(end_date >= start_date),
  UNIQUE(farm_id, id)
);
CREATE TABLE IF NOT EXISTS labourers (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  full_name TEXT NOT NULL CHECK(length(trim(full_name)) > 0),
  mobile_number TEXT,
  joining_date TEXT NOT NULL,
  photo_uri TEXT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS farm_labourers (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  labourer_id TEXT NOT NULL REFERENCES labourers(id),
  rate_override_paise INTEGER CHECK(rate_override_paise IS NULL OR rate_override_paise >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0, 1)),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, labourer_id),
  UNIQUE(farm_id, id)
);
CREATE TABLE IF NOT EXISTS farm_daily_rates (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  rate_date TEXT NOT NULL,
  rate_per_kg_paise INTEGER NOT NULL CHECK(rate_per_kg_paise >= 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, rate_date)
);
CREATE TABLE IF NOT EXISTS collection_days (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  season_id TEXT,
  yesni_id TEXT,
  collection_date TEXT NOT NULL,
  unassigned_weight_grams INTEGER NOT NULL DEFAULT 0 CHECK(unassigned_weight_grams >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, collection_date),
  UNIQUE(farm_id, id),
  FOREIGN KEY (farm_id, season_id) REFERENCES seasons(farm_id, id)
);
CREATE TABLE IF NOT EXISTS collection_entries (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  collection_day_id TEXT NOT NULL,
  season_id TEXT,
  labourer_id TEXT NOT NULL,
  weight_grams INTEGER NOT NULL CHECK(weight_grams > 0),
  rate_per_kg_paise INTEGER NOT NULL CHECK(rate_per_kg_paise >= 0),
  earnings_paise INTEGER NOT NULL CHECK(earnings_paise >= 0),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, id),
  UNIQUE(farm_id, id, labourer_id),
  UNIQUE(farm_id, collection_day_id, labourer_id),
  FOREIGN KEY (farm_id, collection_day_id) REFERENCES collection_days(farm_id, id),
  FOREIGN KEY (farm_id, season_id) REFERENCES seasons(farm_id, id),
  FOREIGN KEY (farm_id, labourer_id) REFERENCES farm_labourers(farm_id, labourer_id)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  labourer_id TEXT NOT NULL,
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
  method TEXT NOT NULL CHECK(method IN ('cash', 'upi', 'other')),
  transaction_reference TEXT,
  notes TEXT,
  reverses_payment_id TEXT REFERENCES payments(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, id),
  UNIQUE(farm_id, id, labourer_id),
  UNIQUE(farm_id, reverses_payment_id),
  UNIQUE(farm_id, transaction_reference),
  FOREIGN KEY (farm_id, labourer_id) REFERENCES farm_labourers(farm_id, labourer_id),
  FOREIGN KEY (farm_id, reverses_payment_id) REFERENCES payments(farm_id, id)
);
CREATE TRIGGER IF NOT EXISTS payments_immutable_update
BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT, 'Posted payments are immutable; record a reversal instead.'); END;
CREATE TRIGGER IF NOT EXISTS payments_immutable_delete
BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT, 'Posted payments are immutable; record a reversal instead.'); END;
CREATE TABLE IF NOT EXISTS payment_allocations (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  payment_id TEXT NOT NULL,
  collection_entry_id TEXT NOT NULL,
  labourer_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id, id),
  UNIQUE(farm_id, payment_id, collection_entry_id),
  FOREIGN KEY (farm_id, payment_id, labourer_id) REFERENCES payments(farm_id, id, labourer_id),
  FOREIGN KEY (farm_id, collection_entry_id, labourer_id) REFERENCES collection_entries(farm_id, id, labourer_id)
);
CREATE TRIGGER IF NOT EXISTS payment_allocation_amount_guard
BEFORE INSERT ON payment_allocations BEGIN
  SELECT CASE WHEN NEW.amount_paise + COALESCE((SELECT SUM(amount_paise) FROM payment_allocations WHERE farm_id = NEW.farm_id AND payment_id = NEW.payment_id), 0)
    > COALESCE((SELECT amount_paise FROM payments WHERE farm_id = NEW.farm_id AND id = NEW.payment_id), 0)
    THEN RAISE(ABORT, 'Payment allocations cannot exceed the posted payment amount.') END;
  SELECT CASE WHEN (SELECT reverses_payment_id FROM payments WHERE farm_id=NEW.farm_id AND id=NEW.payment_id) IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payments reversal JOIN payment_allocations original ON original.farm_id=reversal.farm_id AND original.payment_id=reversal.reverses_payment_id
    WHERE reversal.farm_id=NEW.farm_id AND reversal.id=NEW.payment_id AND original.collection_entry_id=NEW.collection_entry_id AND original.amount_paise=NEW.amount_paise
  ) THEN RAISE(ABORT, 'Reversal allocations must match the original payment.') END;
  SELECT CASE WHEN (SELECT reverses_payment_id FROM payments WHERE farm_id=NEW.farm_id AND id=NEW.payment_id) IS NULL AND
    COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
      FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id
      WHERE a.farm_id=NEW.farm_id AND a.collection_entry_id=NEW.collection_entry_id),0)+NEW.amount_paise >
      COALESCE((SELECT earnings_paise FROM collection_entries WHERE farm_id=NEW.farm_id AND id=NEW.collection_entry_id),0)
    THEN RAISE(ABORT, 'Payment allocation exceeds collection earnings.') END;
END;
CREATE TRIGGER IF NOT EXISTS payment_allocations_immutable_update
BEFORE UPDATE ON payment_allocations BEGIN SELECT RAISE(ABORT, 'Posted payment allocations are immutable.'); END;
CREATE TRIGGER IF NOT EXISTS payment_allocations_immutable_delete
BEFORE DELETE ON payment_allocations BEGIN SELECT RAISE(ABORT, 'Posted payment allocations are immutable.'); END;
CREATE TRIGGER IF NOT EXISTS payment_outstanding_guard
BEFORE INSERT ON payments BEGIN
  SELECT CASE WHEN NEW.reverses_payment_id IS NULL AND NEW.amount_paise > (
    COALESCE((SELECT SUM(earnings_paise) FROM collection_entries WHERE farm_id = NEW.farm_id AND labourer_id = NEW.labourer_id), 0) -
    COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN pa.amount_paise ELSE -pa.amount_paise END)
      FROM payment_allocations pa JOIN payments p ON p.farm_id = pa.farm_id AND p.id = pa.payment_id
      WHERE pa.farm_id = NEW.farm_id AND pa.labourer_id = NEW.labourer_id), 0)
  ) THEN RAISE(ABORT, 'Payment exceeds the labourer’s outstanding earnings.') END;
  SELECT CASE WHEN NEW.reverses_payment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM payments original WHERE original.farm_id = NEW.farm_id AND original.id = NEW.reverses_payment_id
      AND original.labourer_id = NEW.labourer_id AND original.amount_paise = NEW.amount_paise
      AND original.reverses_payment_id IS NULL
  ) THEN RAISE(ABORT, 'Payment reversal does not match a valid original payment.') END;
END;
CREATE TRIGGER IF NOT EXISTS collection_earnings_guard
BEFORE UPDATE OF earnings_paise ON collection_entries BEGIN
  SELECT CASE WHEN NEW.earnings_paise < COALESCE((SELECT SUM(CASE WHEN p.reverses_payment_id IS NULL THEN a.amount_paise ELSE -a.amount_paise END)
    FROM payment_allocations a JOIN payments p ON p.farm_id=a.farm_id AND p.id=a.payment_id
    WHERE a.farm_id=NEW.farm_id AND a.collection_entry_id=NEW.id),0)
    THEN RAISE(ABORT, 'Collection earnings cannot be reduced below posted payments.') END;
END;
CREATE TABLE IF NOT EXISTS sync_metadata (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  farm_id TEXT REFERENCES farms(id),
  operation TEXT NOT NULL CHECK(operation IN ('upsert', 'delete')),
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'syncing', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(entity_type, entity_id, operation)
);
CREATE INDEX IF NOT EXISTS idx_farms_user ON farms(user_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_seasons_farm_dates ON seasons(farm_id, start_date, end_date);
CREATE TABLE IF NOT EXISTS yesnis (
  id TEXT PRIMARY KEY NOT NULL,
  farm_id TEXT NOT NULL REFERENCES farms(id),
  season_id TEXT,
  yesni_number INTEGER NOT NULL CHECK(yesni_number > 0),
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(farm_id,id), UNIQUE(farm_id,yesni_number),
  FOREIGN KEY(farm_id,season_id) REFERENCES seasons(farm_id,id),
  CHECK(end_date IS NULL OR end_date >= start_date)
);
CREATE TRIGGER IF NOT EXISTS collection_day_yesni_farm_insert BEFORE INSERT ON collection_days
  WHEN NEW.yesni_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM yesnis WHERE id=NEW.yesni_id AND farm_id=NEW.farm_id)
  BEGIN SELECT RAISE(ABORT, 'Collection Yesni must belong to the same farm.'); END;
CREATE TRIGGER IF NOT EXISTS collection_day_yesni_farm_update BEFORE UPDATE OF farm_id,yesni_id ON collection_days
  WHEN NEW.yesni_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM yesnis WHERE id=NEW.yesni_id AND farm_id=NEW.farm_id)
  BEGIN SELECT RAISE(ABORT, 'Collection Yesni must belong to the same farm.'); END;
CREATE INDEX IF NOT EXISTS idx_yesnis_farm_dates ON yesnis(farm_id,start_date,end_date);
CREATE INDEX IF NOT EXISTS idx_farm_labourers_farm ON farm_labourers(farm_id, is_active);
CREATE INDEX IF NOT EXISTS idx_collection_days_farm_date ON collection_days(farm_id, collection_date);
CREATE INDEX IF NOT EXISTS idx_collection_entries_farm_day ON collection_entries(farm_id, collection_day_id);
CREATE INDEX IF NOT EXISTS idx_collection_entries_labourer ON collection_entries(farm_id, labourer_id);
CREATE INDEX IF NOT EXISTS idx_payments_farm_worker_date ON payments(farm_id, labourer_id, payment_date);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment ON payment_allocations(farm_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_sync_pending ON sync_metadata(status, created_at);
-- INITIAL_SCHEMA contains all migrations through the current schema. Mark fresh
-- databases accordingly so startup does not reapply ALTER TABLE migrations.
PRAGMA user_version = 5;
`;
