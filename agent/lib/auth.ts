import crypto from "node:crypto";

export const LAB_SESSION_COOKIE = "ptf_session";

export interface LabPrincipal {
  authenticated: boolean;
  principalId: string;
  principalType: "user" | "service" | "local-dev";
  authenticator: string;
}

export function isHostedEnvironment(): boolean {
  return Boolean(process.env.VERCEL || process.env.NODE_ENV === "production");
}

export function isAuthEnforced(): boolean {
  if (process.env.PLAYTESTFORGE_REQUIRE_AUTH === "1") return true;
  return isHostedEnvironment();
}

function getConfiguredAccessCode(): string | null {
  const code = process.env.PLAYTESTFORGE_ACCESS_CODE || process.env.EVE_ACCESS_CODE || "";
  return code.trim().length > 0 ? code.trim() : null;
}

function getSigningSecret(): string | null {
  const explicit = process.env.PLAYTESTFORGE_SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const code = getConfiguredAccessCode();
  if (code) {
    return crypto.createHash("sha256").update(`playtestforge-session-key:${code}`).digest("hex");
  }
  return null;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyAccessCode(candidate: string): boolean {
  const configured = getConfiguredAccessCode();
  if (!configured) return false;
  return safeEqual(candidate.trim(), configured);
}

export function createSessionToken(principalId = "designer"): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const issuedAt = Date.now().toString(36);
  const payload = `${principalId}.${issuedAt}`;
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const secret = getSigningSecret();
  if (!secret) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [principalId, issuedAt, providedSig] = parts;
  if (!principalId || !issuedAt || !providedSig) return null;
  const payload = `${principalId}.${issuedAt}`;
  const expectedSig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(providedSig, expectedSig)) return null;
  return principalId;
}

function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  if (!cookieHeader) return {};
  const map: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

export function authenticateRequest(request: Request): LabPrincipal | null {
  // 1. Check signed HttpOnly cookie
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const cookieToken = cookies[LAB_SESSION_COOKIE];
  if (cookieToken) {
    const principalId = verifySessionToken(cookieToken);
    if (principalId) {
      return {
        authenticated: true,
        principalId,
        principalType: "user",
        authenticator: "playtestforge-cookie",
      };
    }
  }

  // 2. Check Authorization: Bearer <code>
  const authHeader = request.headers.get("authorization");
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (verifyAccessCode(token)) {
      return {
        authenticated: true,
        principalId: "bearer-designer",
        principalType: "user",
        authenticator: "playtestforge-bearer",
      };
    }
  }

  // 3. In local development (when not hosted and PLAYTESTFORGE_REQUIRE_AUTH !== "1"), allow local-dev
  if (!isAuthEnforced()) {
    return {
      authenticated: true,
      principalId: "local-dev",
      principalType: "local-dev",
      authenticator: "local-dev",
    };
  }

  // Hosted production fails closed.
  return null;
}

export function buildSessionCookieHeader(token: string, maxAgeSeconds = 60 * 60 * 12): string {
  const parts = [
    `${LAB_SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHostedEnvironment()) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(): string {
  const parts = [
    `${LAB_SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isHostedEnvironment()) {
    parts.push("Secure");
  }
  return parts.join("; ");
}
