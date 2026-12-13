import type { IncomingMessage, ServerResponse } from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { createMcpServer } from "../../utils/mcp-setup";
import logger from "../../utils/logger";

export const config = {
    api: {
        // The MCP SDK reads the raw request stream and writes the response itself
        bodyParser: false,
        externalResolver: true,
    },
};

let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

// Cloudflare Access signs every request it lets through. With CF_ACCESS_AUD set,
// anything that came through Cloudflare must carry that signature; direct LAN calls
// stay open, as the rest of the API is. Keyed on Cloudflare's own headers because
// Next fills in x-forwarded-for itself.
async function isAllowed(req: IncomingMessage): Promise<boolean> {
    const aud = process.env.CF_ACCESS_AUD;
    if (!aud) return true;
    if (!req.headers["cf-ray"] && !req.headers["cf-connecting-ip"]) return true;

    const team = process.env.CF_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const token = req.headers["cf-access-jwt-assertion"];
    if (!team || typeof token !== "string") return false;
    try {
        jwks ??= createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`));
        await jwtVerify(token, jwks, { issuer: `https://${team}`, audience: aud });
        return true;
    } catch (error) {
        logger.warn({ error: (error as Error).message }, "MCP request rejected: invalid Cloudflare Access JWT");
        return false;
    }
}

function reply(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
    if (!(await isAllowed(req))) return reply(res, 401, "Unauthorized");
    // Stateless: no server-initiated stream (GET) and no session to end (DELETE)
    if (req.method !== "POST") {
        return reply(res, 405, "This endpoint speaks Streamable HTTP only (POST). SSE clients: use supergateway --streamableHttp.");
    }

    const server = createMcpServer();
    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });
    res.on("close", () => {
        void transport.close();
        void server.close();
    });

    try {
        await server.connect(transport);
        await transport.handleRequest(req, res);
    } catch (error) {
        logger.error({ error: (error as Error).message }, "Error in MCP handler");
        if (!res.headersSent) reply(res, 500, "Internal error");
    }
}
