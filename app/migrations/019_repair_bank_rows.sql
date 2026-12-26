-- Repair bank rows that were saved as credit card purchases. They also got a card
-- billing day N: a row dated on or after it, with no billing date of its own, got
-- processed_date = day N-1 of the next month. Only a row that matches that exactly
-- gets its date back. N was 10 in the old nightly sync, for every bank. mercantile
-- and igud were also missing from the bank list, so every other sync saved them with
-- the configured billing_cycle_start_day: both days are tried for them.
-- One statement, so that both CASE tests read the old values. Deletes nothing;
-- a second run matches nothing.
UPDATE transactions SET
  processed_date = CASE
    WHEN transaction_type = 'credit_card'
     AND (
       (EXTRACT(DAY FROM date) >= 10
        AND processed_date = (date_trunc('month', date) + INTERVAL '1 month 8 days')::date)
       OR (vendor IN ('mercantile', 'igud')
        AND EXTRACT(DAY FROM date) >= setting.billing_day
        AND processed_date = (date_trunc('month', date) + INTERVAL '1 month'
                              + (setting.billing_day - 2) * INTERVAL '1 day')::date)
     )
    THEN date ELSE processed_date END,
  transaction_type = 'bank'
-- A missing setting, or one that is not a day of the month, counts as 10.
FROM (
  SELECT COALESCE((
    SELECT (value #>> '{}')::int FROM app_settings
    WHERE key = 'billing_cycle_start_day' AND value #>> '{}' ~ '^([1-9]|[12][0-9]|3[01])$'
  ), 10) AS billing_day
) AS setting
WHERE vendor IN ('hapoalim', 'poalim', 'leumi', 'mizrahi', 'discount', 'yahav', 'union', 'fibi', 'jerusalem', 'onezero', 'pepper',
                 'otsarHahayal', 'otsar_hahayal', 'beinleumi', 'massad', 'pagi', 'mercantile', 'igud')
  AND (transaction_type IS NULL OR transaction_type = 'credit_card');
