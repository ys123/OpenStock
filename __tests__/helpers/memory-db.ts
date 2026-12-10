// A real MongoDB for integration tests (mongodb-memory-server-core). In CI it downloads mongod once; where that host is
// blocked, point MONGOMS_SYSTEM_BINARY at a local mongod. Tests mock '@/database/mongoose' to hand out this connection:
//   vi.mock('@/database/mongoose', async () => (await import('./helpers/memory-db')).mongooseModuleMock());
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server-core';

let server: MongoMemoryServer | null = null;

export async function startMemoryDb(): Promise<void> {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri('openstock-test'));
}

export async function stopMemoryDb(): Promise<void> {
    await mongoose.disconnect();
    await server?.stop();
    server = null;
}

export async function clearMemoryDb(): Promise<void> {
    const db = mongoose.connection.db;
    if (!db) return;
    for (const c of await db.collections()) await c.deleteMany({});
}

export function mongooseModuleMock() {
    return {
        connectToDatabase: async () => mongoose,
        isWorkersRuntime: () => false,
    };
}
