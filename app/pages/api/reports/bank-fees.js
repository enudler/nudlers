import { createApiHandler } from "../../../utils/apiHandler";
import { buildFeeReport, readRange, FEE_NAME_PATTERNS } from "../../../utils/bankFees";

// Transaction dates are Israeli calendar dates, whatever the server's timezone is.
const israelDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
});

// The join is on the unique key of card_ownership, so it cannot multiply rows.
const SQL = `
  SELECT t.identifier, t.vendor, t.name, t.price,
         TO_CHAR(t.date,'YYYY-MM-DD') AS date,
         TO_CHAR(t.processed_date,'YYYY-MM-DD') AS processed_date,
         t.account_number, t.transaction_type,
         co.credential_id, co.linked_bank_account_id,
         co.custom_bank_account_number, co.is_hidden,
         vc.nickname AS vendor_nickname
  FROM transactions t
  LEFT JOIN card_ownership co ON co.vendor = t.vendor AND co.account_number = t.account_number
  LEFT JOIN vendor_credentials vc ON vc.id = co.credential_id
  WHERE t.date >= $1::date AND t.date <= $2::date
    AND t.name LIKE ANY($3::text[])
`;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', ['GET']);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  // One "today" for both the query and the report.
  const today = israelDate.format(new Date());
  const { from, to } = readRange(today);

  return createApiHandler({
    query: () => ({ sql: SQL, params: [from, to, FEE_NAME_PATTERNS] }),
    transform: (result) => buildFeeReport(result.rows, today),
  })(req, res);
}
