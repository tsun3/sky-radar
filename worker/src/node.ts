import relay, { type Env } from './index.ts';

/** The parts of Node's IncomingMessage used here (keeps @types/node out of the project). */
export interface NodeRequest {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

/** The parts of Node's ServerResponse used here. */
export interface NodeResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(chunk?: Uint8Array | string): unknown;
}

/**
 * Run the relay for a Node.js HTTP request (Vercel function, Vite dev server).
 * Vercel routes /fi/… to /relay?path=fi/…; the original path is restored here.
 */
export async function handleNode(req: NodeRequest, res: NodeResponse, env: Env): Promise<void> {
  try {
    const url = new URL(req.url ?? '/', 'http://relay.local');
    const path = url.searchParams.get('path');
    if (path !== null) {
      url.pathname = `/${path.replace(/^\/+/, '')}`;
      url.searchParams.delete('path');
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }
    const response = await relay.fetch(new Request(url, { method: req.method, headers }), env, { waitUntil() {} });
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(new Uint8Array(await response.arrayBuffer()));
  } catch (err) {
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end(String(err));
  }
}
