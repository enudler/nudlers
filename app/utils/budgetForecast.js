/**
 * Budget "left per day" and period-end forecast. Pure functions, no database access.
 *
 * Expected end = spent so far + the typical spend in the rest of a period, where
 * "typical" is the median over the last few periods of what was spent after the
 * same day of the period. All dates are 'YYYY-MM-DD' strings.
 */

export const MIN_FORECAST_DAY = 7;
export const HISTORY_PERIODS = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

// month is 1-based and may overflow into neighbouring years
function toDate(year, month, day) {
    return new Date(Date.UTC(year, month - 1, day));
}

function format(date) {
    return date.toISOString().slice(0, 10);
}

function parse(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = toDate(year, month, day);
    return format(date) === value ? date : null;
}

function diffDays(from, to) {
    return Math.round((parse(to) - parse(from)) / DAY_MS);
}

export function addDays(value, days) {
    return format(new Date(parse(value).getTime() + days * DAY_MS));
}

function monthLength(year, month) {
    return toDate(year, month + 1, 0).getUTCDate();
}

function cycleStart(year, month, startDay) {
    const first = toDate(year, month, 1);
    const length = monthLength(first.getUTCFullYear(), first.getUTCMonth() + 1);
    return format(toDate(year, month, Math.min(startDay, length)));
}

// The period of a given month: a billing cycle starting in it, or the month itself
function monthPeriod(type, year, month, startDay) {
    const day = type === 'billing' ? startDay : 1;
    const start = cycleStart(year, month, day);
    const end = addDays(cycleStart(year, month + 1, day), -1);
    return { key: start.slice(0, 7), type, start, end, days_total: diffDays(start, end) + 1 };
}

/**
 * The period a request asks about: a billing cycle, or exactly one calendar month.
 * @param {{ cycle?: string, startDate?: string, endDate?: string, billingStartDay: number, today: string }} options
 */
export function resolvePeriod({ cycle, startDate, endDate, billingStartDay, today }) {
    let period = null;

    if (cycle) {
        const [year, month] = cycle.split('-').map(Number);
        if (month >= 1 && month <= 12) {
            period = monthPeriod('billing', year, month, billingStartDay);
        }
    } else if (parse(startDate) && parse(endDate)) {
        const [year, month] = startDate.split('-').map(Number);
        const calendar = monthPeriod('calendar', year, month);
        if (calendar.start === startDate && calendar.end === endDate) {
            period = calendar;
        }
    }

    if (!period) {
        return {
            type: null,
            start: cycle ? null : startDate,
            end: cycle ? null : endDate,
            days_total: null,
            days_left: null,
            day: null,
            status: 'unsupported'
        };
    }

    const { type, start, end, days_total } = period;
    const base = { type, start, end, days_total };

    if (today > end) return { ...base, days_left: 0, day: null, status: 'past' };
    if (today < start) return { ...base, days_left: days_total, day: null, status: 'future' };

    const day = diffDays(start, today) + 1;
    return { ...base, days_left: days_total - day + 1, day, status: 'current' };
}

/** The periods immediately before the given one, newest first. */
export function previousPeriods(period, count = HISTORY_PERIODS, billingStartDay = Number(period.start.slice(8))) {
    const [year, month] = period.start.split('-').map(Number);
    return Array.from({ length: count }, (_, i) =>
        monthPeriod(period.type, year, month - i - 1, billingStartDay));
}

/** Why there is no forecast for this period, before looking at any data. */
export function periodBlockReason(period) {
    if (period.status === 'unsupported') return 'unsupported_range';
    if (period.status === 'past') return 'past_period';
    if (period.status === 'future') return 'future_period';
    if (period.day < MIN_FORECAST_DAY) return 'too_early';
    return null;
}

export function hasEnoughHistory(history, historyRowsByPeriod, earliestDate) {
    if (!earliestDate || history.length < HISTORY_PERIODS) return false;
    if (historyRowsByPeriod.some(rows => rows.length === 0)) return false;
    const oldest = history[history.length - 1];
    return earliestDate <= addDays(oldest.start, MIN_FORECAST_DAY - 1);
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const nameKey = row => String(row.name || '').trim().toLowerCase();

function similarAmount(a, b) {
    const diff = Math.abs(a - b);
    return diff <= 5 || diff <= Math.abs(a) * 0.1;
}

const samePayment = (a, b) => nameKey(a) === nameKey(b) && similarAmount(Number(a.price), Number(b.price));

// A plan seen `periodsBack` periods ago has no payment left for the current period
const isEndedInstallment = (row, periodsBack) =>
    row.installments_total > 1 && row.installments_number + periodsBack > row.installments_total;

// Rows of one history period that are expected to happen again later in the current period
function remainderRows(rows, currentRows, start, day, daysTotal, periodsBack) {
    if (day >= daysTotal) return [];

    return rows.filter(row => {
        if (diffDays(start, row.date) + 1 <= day) return false;
        if (isEndedInstallment(row, periodsBack)) return false;

        // A once-a-period charge that was already paid in the current period
        const alreadyPaid = currentRows.some(current => samePayment(row, current))
            && rows.filter(other => samePayment(row, other)).length === 1;
        return !alreadyPaid;
    });
}

const spend = rows => Math.max(0, rows.reduce((sum, row) => sum - Number(row.price), 0));

/**
 * @param historyRowsByPeriod [{ start, rows }] for each history period, newest first
 * @returns medians of the remaining spend: per category, for the whole period,
 *          and over the budgeted categories only
 */
export function remainderMedians({ currentRows, historyRowsByPeriod, day, daysTotal, budgetedCategories = new Set() }) {
    const remainders = historyRowsByPeriod.map(({ start, rows }, index) =>
        remainderRows(rows, currentRows, start, day, daysTotal, index + 1));

    const categories = new Set(remainders.flat().map(row => row.category));
    const byCategory = new Map();
    for (const category of categories) {
        byCategory.set(category, median(remainders.map(rows =>
            spend(rows.filter(row => row.category === category)))));
    }

    return {
        byCategory,
        total: median(remainders.map(spend)),
        budgetedOnly: median(remainders.map(rows =>
            spend(rows.filter(row => budgetedCategories.has(row.category)))))
    };
}

/** Whole amount that can be spent on each remaining day, today included. */
export function leftPerDay(budget, actual, daysLeft) {
    if (!(budget > 0) || !(daysLeft > 0)) return null;
    return Math.floor(Math.max(0, budget - actual) / daysLeft);
}
