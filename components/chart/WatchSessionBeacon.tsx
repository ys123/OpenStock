'use client';

import { useEffect } from 'react';
import { sessionSeconds } from '@/lib/watch';

export const WATCH_SESSION_URL = '/api/behavior/watch-session';

/** Starts a stretch of watching now; stop() returns the beacon body (or null when too short to count). */
export function watchClock(path: string, now: () => number = Date.now) {
    let started: number | null = now();
    return {
        start() { if (started === null) started = now(); },
        stop(): string | null {
            if (started === null) return null;
            const seconds = sessionSeconds(started, now());
            const body = seconds === null ? null : JSON.stringify({ path, startedAt: started, seconds });
            started = null;
            return body;
        },
    };
}

// R30: time on /market or a watch view, for the review page (behavior_events watch_session). A stretch ends when the
// tab goes to the background or the page is left; coming back starts a new one. Sent with sendBeacon so it survives
// the page closing. First-party only; renders nothing.
export default function WatchSessionBeacon({ path }: { path: string }) {
    useEffect(() => {
        const clock = watchClock(path);
        const send = () => {
            const body = clock.stop();
            if (body && typeof navigator !== 'undefined' && navigator.sendBeacon) {
                navigator.sendBeacon(WATCH_SESSION_URL, new Blob([body], { type: 'application/json' }));
            }
        };
        const onVisibility = () => (document.visibilityState === 'hidden' ? send() : clock.start());
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', send);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', send);
            send();
        };
    }, [path]);
    return null;
}
