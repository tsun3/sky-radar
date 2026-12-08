/**
 * The relay as a Vercel function (Node.js). scripts/build-vercel-relay.mjs
 * bundles this file into .vercel/output, which Vercel deploys as is.
 *
 * Settings come from the Vercel project's environment variables; without
 * ALLOWED_ORIGINS the origins of worker/wrangler.toml are used.
 */
import type { Env } from './index.ts';
import { handleNode, type NodeRequest, type NodeResponse } from './node.ts';

/** ALLOWED_ORIGINS from worker/wrangler.toml, filled in at build time. */
declare const __RELAY_ORIGINS__: string;

function processEnv(): Record<string, string | undefined> {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
}

export default function handler(req: NodeRequest, res: NodeResponse): Promise<void> {
  const e = processEnv();
  const env: Env = {
    ALLOWED_ORIGINS: e.ALLOWED_ORIGINS || __RELAY_ORIGINS__,
    ADSBLOL_API_KEY: e.ADSBLOL_API_KEY,
    CACHE_TTL: e.CACHE_TTL,
    USER_AGENT: e.USER_AGENT,
  };
  return handleNode(req, res, env);
}
