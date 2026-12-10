import { DefaultSandbox, defineSandbox } from "eve/sandbox";
import { HostSandbox } from "eve/sandbox/host";

// On Vercel, DefaultSandbox selects Vercel Sandbox; locally (where Docker daemon access is absent),
// HostSandbox executes the fixed simulator CLI directly inside the workspace without global changes.
export const environment = process.env.VERCEL
  ? DefaultSandbox.environment()
  : HostSandbox.environment({ cwd: process.cwd() });

export default defineSandbox(() => environment.open());
