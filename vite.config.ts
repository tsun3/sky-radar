import { defineConfig, type Connect, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };
import relay from './worker/src/index.ts';

/**
 * In development the Cloudflare Worker relay is replaced by the very same
 * handler running inside the Vite server, mounted at /relay.
 * (On machines that need an HTTPS proxy, start Vite with NODE_USE_ENV_PROXY=1.)
 */
function devRelay(): Plugin {
  const handler: Connect.NextHandleFunction = async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
      }
      const request = new Request(url.toString(), { method: req.method, headers });
      const env = {
        ALLOWED_ORIGINS: '*',
        ADSBLOL_API_KEY: process.env.ADSBLOL_API_KEY ?? '',
        CACHE_TTL: '3',
      };
      const response = await relay.fetch(request, env, { waitUntil() {} });
      res.statusCode = response.status;
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'text/plain');
      res.end(String(err));
    }
  };
  return {
    name: 'sky-radar-dev-relay',
    configureServer(server) {
      server.middlewares.use('/relay', handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/relay', handler);
    },
  };
}

/**
 * Fontsource CSS lists a WOFF fallback after every WOFF2 file. All browsers
 * this app targets read WOFF2, so the fallbacks are dropped to keep them out
 * of the build (Noto Sans JP alone has 125 files per weight).
 */
function woff2Only(): Plugin {
  return {
    name: 'sky-radar-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/@fontsource[\\/].+\.css$/.test(id)) return null;
      return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, ''), map: null };
    },
  };
}

export default defineConfig({
  // Relative base so the build works under https://<user>.github.io/<repo>/
  base: './',
  plugins: [woff2Only(), devRelay()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  // MapLibre starts its worker as an ES module.
  worker: { format: 'es' },
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
});
