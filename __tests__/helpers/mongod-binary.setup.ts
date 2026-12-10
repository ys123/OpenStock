// Vitest global setup: fetch the mongod binary once, before any test worker starts. Without it, several test files
// that start an in-memory MongoDB at the same time on a fresh cache (CI) each try to download it, and
// mongodb-memory-server's download lockfile fails one of them ("Cannot unlock file ...lock").
import { MongoBinary } from 'mongodb-memory-server-core';

export default async function setup(): Promise<void> {
    await MongoBinary.getPath();
}
