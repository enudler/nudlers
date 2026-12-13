import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import handler from '../pages/api/mcp';

const { publicKey, privateKey } = await generateKeyPair('RS256');
const localJwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' }] });

vi.mock('jose', async (importOriginal) => ({
    ...(await importOriginal<typeof import('jose')>()),
    createRemoteJWKSet: () => localJwks,
}));

const accessJwt = (aud: string, issuer: string) =>
    new SignJWT({}).setProtectedHeader({ alg: 'RS256', kid: 'test' }).setAudience(aud).setIssuer(issuer).setExpirationTime('5m').sign(privateKey);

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

        it('still serves direct LAN requests', async () => {
            configure();
            const res = await rpc('tools/list');
            expect(res.status).toBe(200);
        });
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
