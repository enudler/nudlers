-- Repair bank rows that the nightly sync saved as credit card purchases.
-- It also gave them the card billing day (10): a row dated on or after it, with no
-- billing date of its own, got processed_date = the 9th of the next month. Only a
-- row that matches that exactly gets its date back. One statement, so that both
-- CASE tests read the old values. Deletes nothing; a second run matches nothing.
UPDATE transactions SET
  processed_date = CASE
    WHEN transaction_type = 'credit_card'
     AND EXTRACT(DAY FROM date) >= 10
     AND processed_date = (date_trunc('month', date) + INTERVAL '1 month 8 days')::date
    THEN date ELSE processed_date END,
  transaction_type = 'bank'
WHERE vendor IN ('hapoalim', 'poalim', 'leumi', 'mizrahi', 'discount', 'yahav', 'union', 'fibi', 'jerusalem', 'onezero', 'pepper',
                 'otsarHahayal', 'otsar_hahayal', 'beinleumi', 'massad', 'pagi', 'mercantile', 'igud')
  AND (transaction_type IS NULL OR transaction_type = 'credit_card');
