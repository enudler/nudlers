import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { NextRequest } from 'next/server';
import handler from '../pages/api/mcp';
import { proxy } from '../proxy';
import { periodParams, spendLine } from '../utils/mcp-setup';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const localJwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] });

vi.mock('jose', async (importOriginal) => ({
    ...(await importOriginal<typeof import('jose')>()),
    createRemoteJWKSet: () => localJwks,
}));

const accessJwt = (aud: string, issuer: string) =>
    new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setAudience(aud).setIssuer(issuer).setExpirationTime('5m').sign(privateKey);

const TOKEN = 'test-token-0123456789abcdef0123456789';
const HEADERS = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };

describe('MCP endpoint', () => {
    let server: Server;
    let url: string;

    beforeAll(async () => {
        server = createServer((req, res) => void handler(req, res));
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/mcp`;
    });

    afterAll(() => new Promise((resolve) => server.close(resolve)));

    afterEach(() => {
        delete process.env.CF_ACCESS_AUD;
        delete process.env.CF_ACCESS_TEAM_DOMAIN;
        delete process.env.NUDLERS_API_TOKEN;
        delete process.env.MCP_ALLOW_WRITES;
        delete process.env.MCP_ALLOWED_HOSTS;
    });

    const rpc = (method: string, extraHeaders: Record<string, string> = {}) =>
        fetch(url, {
            method: 'POST',
            headers: { ...HEADERS, ...extraHeaders },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }),
        });

    it('lists tools over stateless Streamable HTTP', async () => {
        const res = await rpc('tools/list');
        expect(res.status).toBe(200);
        const names = (await res.json()).result.tools.map((t: { name: string }) => t.name);
        expect(names).toContain('get_monthly_summary');
        expect(names).toContain('add_manual_expense');
    });

    it('hides the write tool when writes are turned off', async () => {
        process.env.MCP_ALLOW_WRITES = 'false';
        const names = (await (await rpc('tools/list')).json()).result.tools.map((t: { name: string }) => t.name);
        expect(names).toContain('get_monthly_summary');
        expect(names).not.toContain('add_manual_expense');
    });

    it('refuses a browser page on another site, and a host that is not on the allow list', async () => {
        expect((await rpc('tools/list', { Origin: 'https://evil.example.com' })).status).toBe(403);
        expect((await rpc('tools/list', { Origin: new URL(url).origin })).status).toBe(200);
        process.env.MCP_ALLOWED_HOSTS = 'nudlers.example.com';
        expect((await rpc('tools/list')).status).toBe(403);
        expect((await rpc('tools/list', { 'X-Forwarded-Host': 'nudlers.example.com' })).status).toBe(200);
    });

    it('rejects GET, since there is no server-initiated stream', async () => {
        const res = await fetch(url, { headers: HEADERS });
        expect(res.status).toBe(405);
    });

    describe('with Cloudflare Access configured', () => {
        const configure = () => {
            process.env.CF_ACCESS_AUD = 'test-aud';
            process.env.CF_ACCESS_TEAM_DOMAIN = 'team.example.com';
        };

        it('rejects a request that came through Cloudflare without an Access JWT', async () => {
            configure();
            const res = await rpc('tools/list', { 'Cf-Connecting-Ip': '203.0.113.7' });
            expect(res.status).toBe(401);
        });

        const viaCloudflare = (jwt: string) => rpc('tools/list', { 'Cf-Ray': 'abc-TLV', 'Cf-Access-Jwt-Assertion': jwt });

        it('accepts a JWT signed for this app, tolerating a URL-style team domain', async () => {
            process.env.CF_ACCESS_AUD = 'test-aud';
            process.env.CF_ACCESS_TEAM_DOMAIN = 'https://team.example.com/';
            const res = await viaCloudflare(await accessJwt('test-aud', 'https://team.example.com'));
            expect(res.status).toBe(200);
        });

        it('rejects a JWT issued for another Access app', async () => {
            configure();
            const res = await viaCloudflare(await accessJwt('other-app', 'https://team.example.com'));
            expect(res.status).toBe(401);
        });

        it('rejects a JWT from another team', async () => {
            configure();
            const res = await viaCloudflare(await accessJwt('test-aud', 'https://evil.example.com'));
            expect(res.status).toBe(401);
        });

        it('fails closed when the team domain is missing', async () => {
            process.env.CF_ACCESS_AUD = 'test-aud';
            const res = await rpc('tools/list', { 'Cf-Connecting-Ip': '203.0.113.7', 'Cf-Access-Jwt-Assertion': 'x.y.z' });
            expect(res.status).toBe(401);
        });

        it('no longer serves a request just because it skipped Cloudflare', async () => {
            configure();
            expect((await rpc('tools/list')).status).toBe(401);
        });

        it('serves a direct caller that holds the API token', async () => {
            configure();
            process.env.NUDLERS_API_TOKEN = TOKEN;
            expect((await rpc('tools/list', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200);
            expect((await rpc('tools/list', { Authorization: `Bearer ${'x'.repeat(TOKEN.length)}` })).status).toBe(401);
        });
    });

    it('with only the API token set, needs the token', async () => {
        process.env.NUDLERS_API_TOKEN = TOKEN;
        expect((await rpc('tools/list')).status).toBe(401);
        expect((await rpc('tools/list', { Authorization: TOKEN })).status).toBe(401);
        expect((await rpc('tools/list', { Authorization: `Bearer ${TOKEN}` })).status).toBe(200);
    });
});

describe('API token on every /api route', () => {
    afterEach(() => {
        delete process.env.NUDLERS_API_TOKEN;
        delete process.env.CF_ACCESS_AUD;
        delete process.env.CF_ACCESS_TEAM_DOMAIN;
    });

    const status = async (path: string, headers: Record<string, string> = {}) =>
        (await proxy(new NextRequest(`http://localhost${path}`, { headers }))).status;

    it('leaves the API open when no token is configured', async () => {
        expect(await status('/api/credentials')).toBe(200);
    });

    it('needs the token or an Access JWT once configured, except for the health check', async () => {
        process.env.NUDLERS_API_TOKEN = TOKEN;
        process.env.CF_ACCESS_AUD = 'test-aud';
        process.env.CF_ACCESS_TEAM_DOMAIN = 'team.example.com';
        expect(await status('/api/credentials')).toBe(401);
        expect(await status('/api/credentials', { authorization: 'Bearer wrong' })).toBe(401);
        expect(await status('/api/credentials', { 'cf-access-jwt-assertion': await accessJwt('other-app', 'https://team.example.com') })).toBe(401);
        expect(await status('/api/credentials', { authorization: `Bearer ${TOKEN}` })).toBe(200);
        expect(await status('/api/credentials', { 'cf-access-jwt-assertion': await accessJwt('test-aud', 'https://team.example.com') })).toBe(200);
        expect(await status('/api/ping')).toBe(200);
    });
});

describe('MCP tool helpers', () => {
    it('refuses a lone date instead of answering for another period', () => {
        expect(() => periodParams({ startDate: '2026-01-01' })).toThrow(/both/);
        expect(periodParams({ startDate: '2026-01-01', endDate: '2026-01-31' }).toString()).toBe('startDate=2026-01-01&endDate=2026-01-31');
        expect(periodParams({ billingCycle: '2026-01', startDate: '2026-01-01' }).toString()).toBe('billingCycle=2026-01');
        expect(periodParams({}, false).toString()).toBe('');
        expect(periodParams({}).get('billingCycle')).toMatch(/^\d{4}-\d{2}$/);
    });

    it('does not present a page of rows as the period total', () => {
        // The refund of 30 lowers the total; the bank row is not card spending
        const rows = [{ vendor: 'max', price: -100 }, { vendor: 'visaCal', price: '-50.5' }, { vendor: 'max', price: 30 }, { vendor: 'hapoalim', price: -999 }];
        expect(spendLine(rows, false)).toMatch(/^Total Spent: .*120\.50.* \(4 transactions\)$/);
        expect(spendLine(rows, true)).toMatch(/first 4 transactions: .*120\.50.*not the period total/);
    });
});

describe('signedManualPrice', () => {
    it('stores expenses negative and income positive regardless of input sign', async () => {
        const { signedManualPrice } = await import('../utils/mcp-setup');
        expect(signedManualPrice(50, 'expense')).toBe(-50);
        expect(signedManualPrice(-50, 'expense')).toBe(-50);
        expect(signedManualPrice(50, 'income')).toBe(50);
        expect(signedManualPrice(-50, 'income')).toBe(50);
    });
});
