import { getDB } from "../db";
import logger from '../../../utils/logger.js';
import { BANK_VENDORS } from '../../../utils/constants.js';

import { getBillingCycleSql } from "../../../utils/transaction_logic";
import { getBillingCycleStartDay } from "../utils/scraperUtils";
import {
  HISTORY_PERIODS,
  resolvePeriod,
  previousPeriods,
  periodBlockReason,
  hasEnoughHistory,
  remainderMedians,
  leftPerDay
} from "../../../utils/budgetForecast";

// Ensure the total_budget table exists
async function ensureTotalBudgetTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS total_budget (
      id SERIAL PRIMARY KEY,
      budget_limit FLOAT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

// Current date in Israel as YYYY-MM-DD (the server itself runs in UTC)
function todayInIsrael() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

// Spend expected in the rest of the current period, based on the previous periods
async function loadForecast(client, period, billingStartDay, budgetedCategories) {
  const blocked = periodBlockReason(period);
  if (blocked) return { reason: blocked };

  const history = previousPeriods(period, HISTORY_PERIODS, billingStartDay);
  const isBilling = period.type === 'billing';
  const oldest = history[history.length - 1];
  const current = { ...period, key: period.start.slice(0, 7) };

  const keySql = isBilling
    ? `(${getBillingCycleSql(billingStartDay, 'date', 'processed_date')})`
    : "TO_CHAR(date, 'YYYY-MM')";
  const rowParams = isBilling
    ? [current.key, ...history.map(p => p.key)]
    : [oldest.start, period.end];
  const whereSql = isBilling
    ? `${keySql} IN (${rowParams.map((_, idx) => `$${idx + 1}`).join(', ')})`
    : 'date >= $1 AND date <= $2';
  const bankSql = (offset) => `COALESCE(category, '') != 'Bank'
      AND vendor NOT IN (${BANK_VENDORS.map((_, idx) => `$${idx + offset + 1}`).join(', ')})`;

  const rowsResult = await client.query(`
    SELECT
      ${keySql} as period_key,
      TO_CHAR(date, 'YYYY-MM-DD') as date,
      name,
      price,
      COALESCE(NULLIF(category, ''), 'Uncategorized') as category,
      installments_number,
      installments_total
    FROM transactions
    WHERE ${whereSql}
      AND ${bankSql(rowParams.length)}
  `, [...rowParams, ...BANK_VENDORS]);

  const earliestResult = await client.query(`
    SELECT TO_CHAR(MIN(date), 'YYYY-MM-DD') as earliest
    FROM transactions
    WHERE ${bankSql(0)}
  `, [...BANK_VENDORS]);

  const rowsOf = (key) => rowsResult.rows.filter(row => row.period_key === key);
  const historyRowsByPeriod = history.map(p => ({ start: p.start, rows: rowsOf(p.key) }));

  if (!hasEnoughHistory(history, historyRowsByPeriod.map(p => p.rows), earliestResult.rows[0]?.earliest)) {
    return { reason: 'not_enough_history' };
  }

  return {
    reason: null,
    medians: remainderMedians({
      currentRows: rowsOf(current.key),
      historyRowsByPeriod,
      day: period.day,
      daysTotal: period.days_total,
      budgetedCategories
    })
  };
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", ["GET"]);
    return res.status(405).json({ error: `Method ${req.method} not allowed` });
  }

  const { cycle, startDate, endDate, billingCycle } = req.query;

  // Need either cycle (legacy) or billingCycle or startDate+endDate
  if (!cycle && !billingCycle && (!startDate || !endDate)) {
    return res.status(400).json({
      error: "Either 'cycle'/'billingCycle' (format: YYYY-MM) or 'startDate' and 'endDate' are required"
    });
  }

  const client = await getDB();

  try {
    // Ensure total_budget table exists
    await ensureTotalBudgetTable(client);

    // Get billing start day setting
    const billingStartDay = await getBillingCycleStartDay(client);

    let actualSpendingSql;
    let actualParams;

    // Create placeholders for bank vendors exclusion ($2, $3, ...)
    const bankPlaceholders = BANK_VENDORS.map((_, idx) => `$${idx + 2}`).join(', ');

    if (billingCycle || cycle) {
      // Use billing cycle logic
      const cycleValue = billingCycle || cycle;
      if (!/^\d{4}-\d{2}$/.test(cycleValue)) {
        return res.status(400).json({ error: "Invalid cycle format. Use YYYY-MM format" });
      }

      const effectiveMonthSql = getBillingCycleSql(billingStartDay, 'date', 'processed_date');

      actualSpendingSql = `
        SELECT
          COALESCE(NULLIF(category, ''), 'Uncategorized') as category,
          ABS(ROUND(SUM(price))) as actual_spent
        FROM transactions
        WHERE (${effectiveMonthSql}) = $1
          AND COALESCE(category, '') != 'Bank'
          AND vendor NOT IN (${bankPlaceholders})
        GROUP BY COALESCE(NULLIF(category, ''), 'Uncategorized')
      `;
      actualParams = [cycleValue, ...BANK_VENDORS];
    } else {
      // Use date range (date filter)
      // For date range, parameters start at $3 because $1 and $2 are dates
      const dateBankPlaceholders = BANK_VENDORS.map((_, idx) => `$${idx + 3}`).join(', ');

      actualSpendingSql = `
        SELECT
          COALESCE(NULLIF(category, ''), 'Uncategorized') as category,
          ABS(ROUND(SUM(price))) as actual_spent
        FROM transactions
        WHERE date >= $1 AND date <= $2
          AND COALESCE(category, '') != 'Bank'
          AND vendor NOT IN (${dateBankPlaceholders})
        GROUP BY COALESCE(NULLIF(category, ''), 'Uncategorized')
      `;
      actualParams = [startDate, endDate, ...BANK_VENDORS];
    }

    // Get all general budgets (not cycle-specific anymore)
    const budgetsSql = `
      SELECT
        id,
        category,
        budget_limit
      FROM budgets
      LIMIT 500
    `;

    // Get total budget limit
    const totalBudgetSql = `
      SELECT budget_limit
      FROM total_budget
      LIMIT 1
    `;

    const [actualResult, budgetsResult, totalBudgetResult] = await Promise.all([
      client.query(actualSpendingSql, actualParams),
      client.query(budgetsSql),
      client.query(totalBudgetSql)
    ]);

    // Create a map of actual spending
    const actualMap = new Map();
    for (const row of actualResult.rows) {
      actualMap.set(row.category, parseFloat(row.actual_spent) || 0);
    }

    // Create a map of budgets
    const budgetMap = new Map();
    for (const row of budgetsResult.rows) {
      budgetMap.set(row.category, {
        id: row.id,
        limit: parseFloat(row.budget_limit) || 0
      });
    }

    // Get all unique categories (from both budgets and actual spending)
    const allCategories = new Set([
      ...actualMap.keys(),
      ...budgetMap.keys()
    ]);

    // Build the comparison data
    const comparison = [];
    for (const category of allCategories) {
      const actual = actualMap.get(category) || 0;
      const budgetInfo = budgetMap.get(category);
      const budgetLimit = budgetInfo?.limit || 0;
      const budgetId = budgetInfo?.id || null;

      const remaining = budgetLimit - actual;
      const percentUsed = budgetLimit > 0 ? (actual / budgetLimit) * 100 : 0;

      comparison.push({
        category,
        budget_id: budgetId,
        budget_limit: budgetLimit,
        actual_spent: actual,
        remaining,
        percent_used: Math.round(percentUsed * 10) / 10,
        has_budget: budgetLimit > 0,
        is_over_budget: budgetLimit > 0 && actual > budgetLimit
      });
    }

    // Sort: categories with budgets first, then by percent used descending
    comparison.sort((a, b) => {
      if (a.has_budget && !b.has_budget) return -1;
      if (!a.has_budget && b.has_budget) return 1;
      if (a.has_budget && b.has_budget) {
        return b.percent_used - a.percent_used;
      }
      return b.actual_spent - a.actual_spent;
    });

    const { day, ...period } = resolvePeriod({
      cycle: billingCycle || cycle,
      startDate,
      endDate,
      billingStartDay,
      today: todayInIsrael()
    });
    const budgetedCategories = new Set(comparison.filter(c => c.has_budget).map(c => c.category));
    const { reason, medians } = await loadForecast(client, { ...period, day }, billingStartDay, budgetedCategories);

    // left_per_day, expected_end and expected_over for one budget line
    const outlook = (budget, actual, remainderSpend) => {
      const expectedEnd = medians ? Math.round(actual + remainderSpend) : null;
      return {
        left_per_day: period.status === 'past' ? null : leftPerDay(budget, actual, period.days_left),
        expected_end: expectedEnd,
        expected_over: budget > 0 && expectedEnd !== null && expectedEnd > budget
      };
    };

    for (const item of comparison) {
      Object.assign(item, outlook(item.budget_limit, item.actual_spent, medians?.byCategory.get(item.category) || 0));
    }

    // Calculate totals from category budgets
    const categoryBudgetTotal = comparison.reduce((sum, c) => sum + c.budget_limit, 0);
    const totalActual = comparison.reduce((sum, c) => sum + c.actual_spent, 0);
    const categoryRemaining = categoryBudgetTotal - totalActual;

    // Get overall total spend budget (separate from category budgets)
    const totalSpendBudget = totalBudgetResult.rows.length > 0
      ? parseFloat(totalBudgetResult.rows[0].budget_limit)
      : null;
    const totalSpendRemaining = totalSpendBudget !== null ? totalSpendBudget - totalActual : null;
    const totalSpendPercentUsed = totalSpendBudget !== null && totalSpendBudget > 0
      ? Math.round((totalActual / totalSpendBudget) * 1000) / 10
      : null;

    const budgetedActual = comparison.reduce((sum, c) => sum + (c.has_budget ? c.actual_spent : 0), 0);
    const totalSpendOutlook = totalSpendBudget !== null
      ? outlook(totalSpendBudget, totalActual, medians?.total)
      : { left_per_day: null, expected_end: null, expected_over: false };

    res.status(200).json({
      cycle: billingCycle || cycle || `${startDate} to ${endDate}`,
      period,
      forecast: {
        available: reason === null,
        reason,
        history_periods: reason === null ? HISTORY_PERIODS : 0
      },
      categories: comparison,
      totals: {
        budget: categoryBudgetTotal,
        actual: totalActual,
        remaining: categoryRemaining,
        percent_used: categoryBudgetTotal > 0 ? Math.round((totalActual / categoryBudgetTotal) * 1000) / 10 : 0,
        ...outlook(categoryBudgetTotal, totalActual, medians?.total),
        budgeted_only: {
          budget: categoryBudgetTotal,
          actual: budgetedActual,
          ...outlook(categoryBudgetTotal, budgetedActual, medians?.budgetedOnly)
        }
      },
      // Overall total spend budget across all credit cards
      total_spend_budget: {
        is_set: totalSpendBudget !== null,
        budget_limit: totalSpendBudget,
        actual_spent: totalActual,
        remaining: totalSpendRemaining,
        percent_used: totalSpendPercentUsed,
        is_over_budget: totalSpendBudget !== null && totalActual > totalSpendBudget,
        ...totalSpendOutlook
      }
    });

  } catch (error) {
    logger.error({ error: error.message, stack: error.stack }, "Error in budget_vs_actual API");
    res.status(500).json({
      error: "Internal Server Error"
    });
  } finally {
    client.release();
  }
}
