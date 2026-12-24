-- Keep identical same-day purchases that have different issuer references (#146).
-- No row data is written: provider_id stays NULL on existing rows.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS provider_id TEXT;

DO $$
BEGIN
  BEGIN
    CREATE UNIQUE INDEX IF NOT EXISTS idx_transactions_business_key_v2
    ON transactions (vendor, date, LOWER(TRIM(name)), price,
                     COALESCE(account_number, ''), COALESCE(provider_id, ''))
    WHERE vendor NOT LIKE 'manual_%';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'Could not create unique business key index - duplicates exist';
  END;
END $$;

DROP INDEX IF EXISTS idx_transactions_business_key;
