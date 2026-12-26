-- When a payment of another card company's bill was set to what it counts
-- (utils/cardBillPayments.js). A row is settled once, so a price typed back stays.
-- No row data is written.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS bill_settled_at TIMESTAMP;
