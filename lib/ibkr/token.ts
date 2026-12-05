// The Flex token's expiry (R10): IBKR shows it when the token is generated, and the user types it into Profile.
// From 14 days before, Overview warns; once it has passed, the daily pull stops (one quiet notice, no error spam).

export const WARN_DAYS = 14;
export type TokenState = { state: 'ok' | 'expiring' | 'expired'; daysLeft: number };

const dayNumber = (ymd: string) => Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86_400_000);

/** `today` and `expiresOn` are YYYY-MM-DD; the token still works on its expiry day. */
export function tokenState(expiresOn: string, today: string): TokenState {
    const daysLeft = dayNumber(expiresOn) - dayNumber(today);
    return { state: daysLeft < 0 ? 'expired' : daysLeft <= WARN_DAYS ? 'expiring' : 'ok', daysLeft };
}

export const QUERY_ID_RE = /^\d{3,12}$/;
export const TOKEN_RE = /^[A-Za-z0-9]{10,64}$/;
