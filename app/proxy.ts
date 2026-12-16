import { NextResponse, type NextRequest } from "next/server";
import { isApiRequestAllowed } from "./utils/api-auth";

export const config = { matcher: "/api/:path*" };

export async function proxy(request: NextRequest) {
    // Opt-in: without the token the API behaves as before. /api/ping stays open for health checks.
    if (!process.env.NUDLERS_API_TOKEN || request.nextUrl.pathname === "/api/ping") return NextResponse.next();
    const allowed = await isApiRequestAllowed((name) => request.headers.get(name) ?? undefined);
    return allowed ? NextResponse.next() : NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}
