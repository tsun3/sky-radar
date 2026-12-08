// Builds the relay as a Vercel function using the Build Output API (v3).
// Vercel runs this as the build command (see vercel.json) and deploys
// .vercel/output as is: no framework detection, no TypeScript compile on Vercel.
//
//   node scripts/build-vercel-relay.mjs
//
// RELAY_REGION (default hnd1 = Tokyo) chooses where the function runs.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { rolldown } from 'rolldown';

const OUT = '.vercel/output';
const FN = `${OUT}/functions/relay.func`;
const region = process.env.RELAY_REGION || 'hnd1';

// One list of allowed browser origins for both relays: the Worker's.
const toml = await readFile('worker/wrangler.toml', 'utf8');
const origins = /^ALLOWED_ORIGINS\s*=\s*"([^"]*)"/m.exec(toml)?.[1];
if (!origins) throw new Error('ALLOWED_ORIGINS not found in worker/wrangler.toml');

await rm(OUT, { recursive: true, force: true });
await mkdir(FN, { recursive: true });

const bundle = await rolldown({
  input: 'worker/src/vercel.ts',
  platform: 'node',
  transform: { define: { __RELAY_ORIGINS__: JSON.stringify(origins) } },
});
await bundle.write({ file: `${FN}/index.mjs`, format: 'esm' });
await bundle.close();

const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
await writeFile(
  `${FN}/.vc-config.json`,
  json({
    runtime: 'nodejs22.x',
    handler: 'index.mjs',
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
    maxDuration: 15,
    regions: [region],
  }),
);

await mkdir(`${OUT}/static`, { recursive: true });
await writeFile(
  `${OUT}/static/index.html`,
  '<!doctype html><meta charset="utf-8"><title>sky-radar relay</title>' +
    '<p>sky-radar relay: <a href="health">/health</a></p>\n',
);

// Every relay path goes to the one function; the path travels in ?path=.
await writeFile(
  `${OUT}/config.json`,
  json({
    version: 3,
    routes: [{ src: '^/(health|(?:fi|lol)/.+)$', dest: '/relay?path=$1' }],
  }),
);

console.log(`Vercel relay written to ${OUT} (region ${region})`);
