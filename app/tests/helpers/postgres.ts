import net from 'net';
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

/**
 * A throwaway Postgres for tests that need real SQL, reached through the real `pg` driver.
 *
 * With TEST_DATABASE_URL set, a temporary database is created on that server.
 * Otherwise PGlite (Postgres compiled to WebAssembly) runs in this process, so the
 * tests also run where no server is available. PGlite has a single session: it
 * cannot show how two concurrent connections behave.
 */
export interface TestDatabase {
    client: pg.Client;
    close: () => Promise<void>;
}

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');

export async function applyMigrations(client: pg.Client, filter: (file: string) => boolean = () => true) {
    for (const file of fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort()) {
        if (!filter(file)) continue;
        await client.query('BEGIN');
        await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
        await client.query('COMMIT');
    }
}

export async function createTestDatabase(): Promise<TestDatabase> {
    return process.env.TEST_DATABASE_URL
        ? createOnServer(process.env.TEST_DATABASE_URL)
        : createInProcess();
}

async function createOnServer(url: string): Promise<TestDatabase> {
    const name = `nudlers_test_${process.pid}_${Date.now()}`;
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    const target = new URL(url);
    target.pathname = `/${name}`;
    const client = new pg.Client({ connectionString: target.toString() });
    await client.connect();
    return {
        client,
        close: async () => {
            await client.end();
            await admin.query(`DROP DATABASE ${name}`);
            await admin.end();
        }
    };
}

async function createInProcess(): Promise<TestDatabase> {
    const db = await PGlite.create();
    // Speaks the wire protocol, so parameters, row counts and errors are those of `pg`.
    const server = net.createServer(socket => {
        let buffer = Buffer.alloc(0);
        let started = false;
        let queue = Promise.resolve();
        socket.on('data', (chunk: Buffer) => {
            buffer = Buffer.concat([buffer, chunk]);
            for (;;) {
                // Only the startup message has no leading type byte.
                const header = started ? 1 : 0;
                if (buffer.length < header + 4) return;
                const length = header + buffer.readInt32BE(header);
                if (buffer.length < length) return;
                const message = buffer.subarray(0, length);
                buffer = buffer.subarray(length);
                if (message[0] === 'X'.charCodeAt(0) && started) return;
                started = true;
                queue = queue.then(async () => {
                    socket.write(await db.execProtocolRaw(new Uint8Array(message)));
                }).catch(err => { socket.destroy(err); });
            }
        });
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as net.AddressInfo;
    const client = new pg.Client({ host: '127.0.0.1', port, user: 'postgres', database: 'postgres', ssl: false });
    await client.connect();
    return {
        client,
        close: async () => {
            await client.end();
            await new Promise(resolve => server.close(resolve));
            await db.close();
        }
    };
}
