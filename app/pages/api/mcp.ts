import type { IncomingMessage, ServerResponse } from "http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createMcpServer } from "../../utils/mcp-setup";
import { isApiRequestAllowed, isForeignOrigin } from "../../utils/api-auth";
import logger from "../../utils/logger";

export const config = {
    api: {
        // The MCP SDK reads the raw request stream and writes the response itself
        bodyParser: false,
        externalResolver: true,
    },
};

function reply(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message } }));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
    const header = (name: string) => {
        const value = req.headers[name];
        return Array.isArray(value) ? value[0] : value;
    };
    if (!(await isApiRequestAllowed(header, true))) return reply(res, 401, "Unauthorized");
    const host = header("x-forwarded-host")?.split(",")[0].trim() || header("host");
    const allowedHosts = process.env.MCP_ALLOWED_HOSTS?.split(",").map((h) => h.trim()).filter(Boolean);
    if (allowedHosts?.length && !allowedHosts.includes((host ?? "").replace(/:\d+$/, ""))) return reply(res, 403, "Forbidden host");
    if (isForeignOrigin(header("origin"), host)) return reply(res, 403, "Forbidden origin");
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
