-- A login the provider refused (password change, wrong password, blocked).
-- The nightly sync skips such an account until it works again.
ALTER TABLE vendor_credentials ADD COLUMN IF NOT EXISTS login_refused_type TEXT;
ALTER TABLE vendor_credentials ADD COLUMN IF NOT EXISTS login_refused_at TIMESTAMP;
