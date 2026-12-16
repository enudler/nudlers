import { timingSafeEqual } from "crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import logger from "./logger";

type HeaderReader = (name: string) => string | undefined;

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

function bearerMatches(authorization: string | undefined, token: string): boolean {
    const given = Buffer.from((authorization ?? "").replace(/^bearer /i, "Bearer "));
    const expected = Buffer.from(`Bearer ${token}`);
    return given.length === expected.length && timingSafeEqual(given, expected);
}

async function accessJwtValid(jwt: string | undefined, aud: string): Promise<boolean> {
    const team = process.env.CF_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (!team || !jwt) return false;
    try {
        jwks ??= createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
        await jwtVerify(jwt, jwks, { issuer: `https://${team}`, audience: aud });
        return true;
    } catch (error) {
        logger.warn({ error: (error as Error).message }, "API request rejected: invalid Cloudflare Access JWT");
        return false;
    }
}

/**
 * The app has no login of its own. A request is let in by NUDLERS_API_TOKEN as a
 * bearer token, or by a Cloudflare Access JWT when CF_ACCESS_AUD is set. With
 * neither configured the API is open, as it always was; the MCP endpoint alone
 * closes as soon as Cloudflare Access is configured.
 */
export async function isApiRequestAllowed(header: HeaderReader, isMcp = false): Promise<boolean> {
    const token = process.env.NUDLERS_API_TOKEN;
    const aud = process.env.CF_ACCESS_AUD;
    if (token && bearerMatches(header("authorization"), token)) return true;
    if (aud && (await accessJwtValid(header("cf-access-jwt-assertion"), aud))) return true;
    if (token) return false;
    return !(isMcp && aud);
}

/** A page on another site must not drive the API from the user's browser (CSRF). DNS rebinding needs MCP_ALLOWED_HOSTS. */
export function isForeignOrigin(origin: string | undefined, host: string | undefined): boolean {
    if (!origin) return false;
    try {
        return new URL(origin).host !== host;
    } catch {
        return true;
    }
}
