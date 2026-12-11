// Vitest global setup: fetch the mongod binary once, before any test worker starts. Without it, several test files
// that start an in-memory MongoDB at the same time on a fresh cache (CI) each try to download it, and
// mongodb-memory-server's download lockfile fails one of them ("Cannot unlock file ...lock").
import { MongoBinary } from 'mongodb-memory-server-core';

// Where the download host is blocked (an offline machine, a sandbox), a failure here must not stop the whole suite:
// only the database tests need mongod, and they fail on their own with the same error.
export default async function setup(): Promise<void> {
    try {
        await MongoBinary.getPath();
    } catch (e) {
        console.warn(`[tests] mongod not available, database tests will fail: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    }
}
