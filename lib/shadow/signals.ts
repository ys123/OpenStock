// The shadow signals under test (T9), and the symbols they are tested on. Every pair is one test for the Bonferroni
// threshold in gates.ts, so adding a signal or a symbol raises the bar for all of them.
export const SHADOW_SIGNALS = ['ladder'] as const;
export type ShadowSignal = (typeof SHADOW_SIGNALS)[number];
export const SHADOW_SYMBOLS = ['QQQI'] as const;
export const SHADOW_TESTS = SHADOW_SIGNALS.length * SHADOW_SYMBOLS.length;
