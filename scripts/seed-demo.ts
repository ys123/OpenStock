// R24: demo data for looking at the real pages without any API key: one user, the QQQI 100% policy, funding day 8,
// two months of Schwab deposits and weekly fills, one IBKR snapshot, a few starred symbols with notes, and stored daily
// bars up to the last finished session. R31: QQQI pays a monthly distribution (divCash on its ex-dates, and in the
// ledger each payment with its NRA withholding), one confirmed calendar event for QQQI, and SCHD bars for a symbol
// outside the plan (its stock page opens on the watch view). Only for a throwaway database (scripts/e2e-screens.ts starts one in memory).
//
//   MONGODB_URI=mongodb://127.0.0.1:27017/openstock-demo npx tsx scripts/seed-demo.ts
//
// It refuses a database that already has users, so it can't write into a real instance by mistake.

import { MongoClient, type Db } from 'mongodb';
import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { addDays, dayOfWeek, isTradingDay, nowInNewYork, shiftMonth, ymd } from '../lib/nyse-calendar';

export const DEMO_USER = { name: 'Demo', email: 'demo@openstock.local', password: 'demo-password-1' };
export const DEMO_SYMBOLS = ['QQQI', 'QQQ', 'VOO', 'NVDA', 'MSFT', 'SCHD'] as const;
const START_PRICE: Record<(typeof DEMO_SYMBOLS)[number], number> = { QQQI: 52, QQQ: 520, VOO: 560, NVDA: 160, MSFT: 450, SCHD: 27 };
export const QQQI_DISTRIBUTION = 0.55; // per share, monthly
export const DEMO_WITHHOLDING = 0.3;
const MONTHLY_CENTS = 200_000; // $2,000 a month
const BAR_SESSIONS = 300;

// A fixed pseudo-random walk, so every run draws the same pages
function walk(seed: number) {
    let x = seed >>> 0;
    return () => {
        x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
        return x / 2 ** 32 - 0.5;
    };
}

/** The last BAR_SESSIONS trading days before `today` (New York date): finished sessions only. */
export function sessionsBefore(today: string, count = BAR_SESSIONS): string[] {
    const out: string[] = [];
    for (let d = addDays(today, -1); out.length < count; d = addDays(d, -1)) if (isTradingDay(d)) out.unshift(d);
    return out;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type DemoBar = { symbol: string; date: string; open: number; high: number; low: number; close: number; adjClose: number; divCash: number; splitFactor: number; source: 'tiingo'; fetchedAt: Date };

export function demoBars(today: string, now: Date): DemoBar[] {
    const dates = sessionsBefore(today);
    return DEMO_SYMBOLS.flatMap((symbol, i) => {
        const rnd = walk(1000 + i);
        let close = START_PRICE[symbol];
        return dates.map((date, k) => {
            const open = round2(close * (1 + rnd() * 0.01));
            close = round2(Math.max(1, open * (1 + rnd() * 0.03 + 0.0004)));
            const high = round2(Math.max(open, close) * (1 + Math.abs(rnd()) * 0.01));
            const low = round2(Math.min(open, close) * (1 - Math.abs(rnd()) * 0.01));
            // QQQI goes ex on the first session of each month
            const divCash = symbol === 'QQQI' && k > 0 && dates[k - 1].slice(0, 7) !== date.slice(0, 7) ? QQQI_DISTRIBUTION : 0;
            return { symbol, date, open, high, low, close, adjClose: close, divCash, splitFactor: 1, source: 'tiingo' as const, fetchedAt: now };
        });
    });
}

/** The first trading day of each Monday-Friday week in [from, to). */
function weeklyDates(from: string, to: string): string[] {
    const out: string[] = [];
    let monday = addDays(from, -((dayOfWeek(from) + 6) % 7));
    for (; monday < to; monday = addDays(monday, 7)) {
        for (let k = 0; k < 5; k++) {
            const d = addDays(monday, k);
            if (isTradingDay(d)) { if (d >= from && d < to) out.push(d); break; }
        }
    }
    return out;
}

/** Everything but the user, for `userId`, as of `now`. Pure, so a test can check it. */
export function demoData(userId: string, now: Date) {
    const today = nowInNewYork(now).date;
    const [y, m] = today.split('-').map(Number);
    const bars = demoBars(today, now);
    const closeOn = (symbol: string, date: string) => bars.find((b) => b.symbol === symbol && b.date === date)?.close
        ?? bars.filter((b) => b.symbol === symbol && b.date <= date).at(-1)?.close ?? START_PRICE.QQQI;
    const stamp = { userId, createdAt: now, updatedAt: now };

    // Two months: deposits on the 8th (funding day), weekly buys of QQQI from the first trading day after it; this
    // month's deposit too once the 8th has passed, so the ledger's cash covers this week's order (R39)
    const months = [shiftMonth(y, m, -2), shiftMonth(y, m, -1)];
    const deposits = ymd(y, m, 8) <= today ? [...months, [y, m] as [number, number]] : months;
    const cashFlows = deposits.map(([cy, cm]) => {
        const date = ymd(cy, cm, 8);
        return { ...stamp, account: 'schwab', postedDate: date, effectiveDate: date, type: 'deposit', symbol: '', amountCents: MONTHLY_CENTS, action: 'MoneyLink Deposit', description: 'DEMO DEPOSIT', sourceRef: `demo:deposit:${date}`, source: 'manual' };
    });
    const firstBuy = addDays(ymd(months[0][0], months[0][1], 8), 1);
    const buyDays = weeklyDates(firstBuy, today);
    const per = Math.floor(MONTHLY_CENTS / 4);
    const fills = buyDays.map((date) => {
        const price = closeOn('QQQI', date);
        const qty = Math.max(1, Math.floor(per / 100 / price));
        return { ...stamp, account: 'schwab', postedDate: date, effectiveDate: date, symbol: 'QQQI', qty, price, feesCents: 0, amountCents: -Math.round(qty * price * 100), action: 'Buy', description: 'DEMO QQQI', sourceRef: `demo:fill:${date}`, source: 'manual' };
    });
    // QQQI's distributions on what was held at each ex-date, paid two sessions later, each with its NRA withholding
    for (const ex of bars.filter((b) => b.symbol === 'QQQI' && b.divCash > 0 && b.date > firstBuy && b.date < today)) {
        const held = fills.filter((f) => f.effectiveDate < ex.date).reduce((s, f) => s + f.qty, 0);
        if (held <= 0) continue;
        const pay = addDays(ex.date, 2);
        if (pay >= today) continue;
        const gross = Math.round(held * ex.divCash * 100);
        cashFlows.push({ ...stamp, account: 'schwab', postedDate: pay, effectiveDate: pay, type: 'distribution', symbol: 'QQQI', amountCents: gross, action: 'Qualified Dividend', description: 'DEMO QQQI DISTRIBUTION', sourceRef: `demo:dist:${pay}`, source: 'manual' });
        cashFlows.push({ ...stamp, account: 'schwab', postedDate: pay, effectiveDate: pay, type: 'other', symbol: 'QQQI', amountCents: -Math.round(gross * DEMO_WITHHOLDING), action: 'NRA Tax Adj', description: 'DEMO QQQI NRA WITHHOLDING', sourceRef: `demo:nra:${pay}`, source: 'manual' });
    }
    const lastSession = bars.at(-1)!.date;
    // R46: the Schwab numbers typed in at each of the last two month ends, matching the ledger as of that day, so
    // /ledger shows a reconciliation record (R41)
    const sessionOnOrBefore = (d: string) => { let x = d; while (!isTradingDay(x)) x = addDays(x, -1); return x; };
    const schwabStatements = months.map(([cy, cm]) => sessionOnOrBefore(addDays(ymd(...shiftMonth(cy, cm, 1), 1), -1)))
        .filter((asOf) => asOf < today)
        .map((asOf) => {
            const qty = fills.filter((f) => f.effectiveDate <= asOf).reduce((sum, f) => sum + f.qty, 0);
            const cashCents = [...fills, ...cashFlows].filter((e) => e.effectiveDate <= asOf).reduce((sum, e) => sum + e.amountCents, 0);
            return { userId, account: 'schwab', source: 'manual', asOf, positions: qty ? [{ symbol: 'QQQI', qty }] : [], cashCents, createdAt: new Date(`${asOf}T22:00:00Z`) };
        });
    const statements = [{ userId, account: 'ibkr', source: 'ibkr_flex', asOf: lastSession, positions: [{ symbol: 'NVDA', qty: 4 }, { symbol: 'MSFT', qty: 1 }], cashCents: 25_000, createdAt: now }, ...schwabStatements];
    const watchlist = [
        { symbol: 'QQQI', company: 'NEOS Nasdaq-100 High Income ETF', note: 'The plan ETF: income while I wait.' },
        { symbol: 'VOO', company: 'Vanguard S&P 500 ETF' },
        { symbol: 'NVDA', company: 'NVIDIA Corp', note: 'Data-center demand; check the 10-Q each quarter.' },
        { symbol: 'MSFT', company: 'Microsoft Corp' },
        // R46: watched, not in the plan: their bars are stored, so SCHD's watch view and /market's QQQ line draw
        { symbol: 'SCHD', company: 'Schwab US Dividend Equity ETF' },
        { symbol: 'QQQ', company: 'Invesco QQQ Trust' },
    ].map((w, i) => ({ userId, ...w, addedAt: new Date(now.getTime() - i * 60_000) }));
    const effective = new Date(now.getTime() - 90 * 86_400_000);
    const policy = [{ userId, version: 1, settings: { symbol: 'QQQI', orderType: 'single', shares: 'whole', coolingDays: 7, singleStockLimit: 0.15, etfTargets: [{ symbol: 'QQQI', weight: 10_000 }] }, reason: 'Demo: QQQI 100%, one order a week.', createdAt: effective, effectiveAt: effective }];
    const cycleKey = `${y}-${String(m).padStart(2, '0')}`;
    const prevKey = `${months[1][0]}-${String(months[1][1]).padStart(2, '0')}`;
    const orderSettings = [{ userId, settings: { month: { [prevKey]: '2000', [cycleKey]: '2000' }, over: {}, sym: 'QQQI', manual: {}, plan: 'single', mode: 'whole', closed: [], recent: [] }, updatedAt: now }];
    const prefs = [{ userId, focusMode: false, fundingSchedule: [{ from: '2026-12', day: 8 }], createdAt: now, updatedAt: now }];
    // One confirmed calendar event on QQQI, about six weeks back (a demo sentence and link, not a real filing)
    const eventDate = bars.filter((b) => b.symbol === 'QQQI').at(-30)!.date;
    const events = [{ userId, symbol: 'QQQI', type: 'index_add', date: eventDate, quote: 'DEMO: an example confirmed event, shown as a marker on the chart.', url: 'https://example.com/demo-event', candidateId: 'demo-event-1', confirmedAt: now }];
    const barStatus = DEMO_SYMBOLS.map((symbol) => ({ symbol, lastAttemptAt: now, lastSuccessAt: now, lastError: null, lastErrorAt: null }));
    // The last Schwab CSV import, two days ago: the order card's 35-day guard (R39) sees an up-to-date ledger
    const imports = [{ userId, account: 'schwab', source: 'schwab_csv', fileName: 'demo.csv', fileSha256: 'demo', added: fills.length + cashFlows.length, skipped: 0, warnings: [], createdAt: new Date(now.getTime() - 2 * 86_400_000) }];
    return { bars, fills, cashFlows, statements, watchlist, policy, orderSettings, prefs, barStatus, events, imports };
}

/** Creates the demo user through Better Auth itself (the same records sign-up writes) and fills the database. */
export async function seedDemo(db: Db, now = new Date()): Promise<{ userId: string }> {
    if (await db.collection('user').countDocuments() > 0) throw new Error('seed-demo: this database already has users; use an empty one');
    const auth = betterAuth({ database: mongodbAdapter(db), secret: 'seed-demo-only-secret-0123456789abcdef', emailAndPassword: { enabled: true } });
    const res = await auth.api.signUpEmail({ body: DEMO_USER });
    const userId = String(res.user.id);
    const d = demoData(userId, now);
    await db.collection('market_daily_bars').insertMany(d.bars);
    await db.collection('market_bar_status').insertMany(d.barStatus);
    await db.collection('ledger_fills').insertMany(d.fills);
    await db.collection('ledger_cash_flows').insertMany(d.cashFlows);
    await db.collection('ledger_statements').insertMany(d.statements);
    await db.collection('watchlists').insertMany(d.watchlist);
    await db.collection('policy_versions').insertMany(d.policy);
    await db.collection('order_settings').insertMany(d.orderSettings);
    await db.collection('user_prefs').insertMany(d.prefs);
    await db.collection('events_calendar').insertMany(d.events);
    await db.collection('ledger_imports').insertMany(d.imports);
    return { userId };
}

// Run directly: seed the database MONGODB_URI names
if (process.argv[1] && /seed-demo\.ts$/.test(process.argv[1])) {
    const uri = process.env.MONGODB_URI;
    if (!uri) {
        console.error('seed-demo: set MONGODB_URI to an empty, throwaway database');
        process.exit(1);
    }
    void (async () => {
        const client = await new MongoClient(uri).connect();
        try {
            const { userId } = await seedDemo(client.db());
            console.log(`seed-demo: user ${DEMO_USER.email} / ${DEMO_USER.password} (${userId})`);
        } finally {
            await client.close();
        }
    })().catch((e) => { console.error(e); process.exit(1); });
}
