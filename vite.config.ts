import react from '@vitejs/plugin-react';
import type { IncomingMessage } from 'node:http';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Serves api/predict.ts during `npm run dev`, so AI suggestions can be tested locally with a key in
 * .env. In production, Vercel runs api/predict.ts as a serverless function instead.
 */
function devApi(): Plugin {
  return {
    name: 'spirit-telegraph-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/predict', async (req: IncomingMessage, res) => {
        try {
          const mod = (await server.ssrLoadModule('/api/predict.ts')) as {
            POST: (request: Request) => Promise<Response>;
          };
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk as Buffer);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === 'string') headers.set(k, v);
          }
          if (!headers.has('x-forwarded-for') && req.socket.remoteAddress) {
            headers.set('x-forwarded-for', req.socket.remoteAddress);
          }
          const request = new Request(`http://localhost${req.url ?? ''}`, {
            method: req.method ?? 'GET',
            headers,
            body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
          });
          const response = await mod.POST(request);
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch {
          res.statusCode = 500;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: 'Local prediction API failed' }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Make server-only keys from .env visible to the local API (never to the browser bundle).
  const env = loadEnv(mode, process.cwd(), '');
  for (const key of ['ANTHROPIC_API_KEY', 'PREDICT_MODEL']) {
    if (env[key] && !process.env[key]) process.env[key] = env[key];
  }

  // On GitHub Pages the app lives at /spirit-telegraph/; locally it lives at /.
  const base = mode === 'production' ? '/spirit-telegraph/' : '/';

  return {
    base,
    plugins: [
      react(),
      devApi(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['favicon.svg'],
        manifest: {
          name: 'Spirit Telegraph',
          short_name: 'Telegraph',
          description:
            'A single-switch Morse communicator that gives a voice to people who can\u2019t speak or type.',
          theme_color: '#17110d',
          background_color: '#17110d',
          display: 'standalone',
          icons: [{ src: 'favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,woff,woff2}'],
          globIgnores: ['models/**'],
          navigateFallbackDenylist: [/^\/api\//],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          runtimeCaching: [
            {
              // The face model and MediaPipe WASM: cached after first use.
              urlPattern: ({ url }) =>
                url.pathname.startsWith('/models/') || url.hostname === 'storage.googleapis.com',
              handler: 'CacheFirst',
              options: { cacheName: 'face-model', expiration: { maxEntries: 30 } },
            },
          ],
        },
      }),
    ],
  };
});
