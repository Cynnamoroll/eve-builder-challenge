import {
  authenticateRequest,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  isAuthEnforced,
  verifyAccessCode,
} from "@/agent/lib/auth";

export async function GET(request: Request) {
  const principal = authenticateRequest(request);
  return Response.json(
    {
      authRequired: isAuthEnforced(),
      authenticated: Boolean(principal),
      principalId: principal?.principalId ?? null,
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: Request) {
  let body: { accessCode?: string } = {};
  try {
    body = (await request.json()) as { accessCode?: string };
  } catch {
    return Response.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const code = typeof body.accessCode === "string" ? body.accessCode : "";
  if (!verifyAccessCode(code)) {
    return Response.json(
      { ok: false, error: "Invalid access code." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const token = createSessionToken("designer");
  if (!token) {
    return Response.json(
      { ok: false, error: "Access code authentication is not configured on this server." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }

  return Response.json(
    { ok: true, authenticated: true },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": buildSessionCookieHeader(token),
      },
    },
  );
}

export async function DELETE() {
  return Response.json(
    { ok: true, authenticated: false },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": buildClearSessionCookieHeader(),
      },
    },
  );
}
