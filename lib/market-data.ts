// How fresh market numbers are. Safe to import from client components (no keys here).
//
//   cached   (default) Quotes refresh hourly, shared by every user via the data cache.
//   realtime           With your own Finnhub keys: quotes refresh every 15s.
export type DataMode = 'cached' | 'realtime';

export const DATA_MODE: DataMode = process.env.NEXT_PUBLIC_OPENSTOCK_DATA_MODE === 'realtime' ? 'realtime' : 'cached';

export const QUOTE_TTL_SECONDS = DATA_MODE === 'realtime' ? 15 : 3600;

export const isRealtime = DATA_MODE === 'realtime';

// Price alerts are paused. The background job that checked prices every 5 minutes has been removed, so nothing checks
// prices any more: saved alerts are kept and listed but never fire, and new ones can't be set. Turn this back on
// once a new checker exists. Typed as boolean so TypeScript doesn't treat the enabled branches as unreachable.
export const alertsEnabled: boolean = false;
