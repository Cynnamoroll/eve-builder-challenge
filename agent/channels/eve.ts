import { type AuthFn, localDev, vercelOidc } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { authenticateRequest } from "../lib/auth";

const labSessionAuth: AuthFn<Request> = async (request) => {
  const principal = authenticateRequest(request);
  // Let localDev() handle local development when no explicit cookie/bearer was sent
  if (!principal || principal.authenticator === "local-dev") {
    return null;
  }
  return {
    authenticator: principal.authenticator,
    principalId: principal.principalId,
    principalType: principal.principalType,
    attributes: { role: "designer" },
  };
};

// Protected route policy: NEVER uses none().
// Production/hosted requests fail closed (401) unless authenticated via lab access session/bearer or Vercel OIDC.
export default eveChannel({
  auth: [labSessionAuth, vercelOidc(), localDev()],
});
