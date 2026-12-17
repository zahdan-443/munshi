import { Hono } from 'hono';
import type { Env } from './env';
import { registerApi, runScheduledBriefing } from './routes/api';

const app = new Hono<{ Bindings: Env }>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
  c.header(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://apis.google.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.googleusercontent.com; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://www.googleapis.com https://firestore.googleapis.com https://apis.google.com https://warraich-goods.firebaseapp.com; frame-src https://warraich-goods.firebaseapp.com https://accounts.google.com https://apis.google.com; media-src 'self' blob:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
});

app.onError((error, c) => {
  console.error('unhandled error', error);
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'server_error', message: 'Something went wrong in Munshi.' }, 500);
  }
  return c.text('Something went wrong.', 500);
});

registerApi(app);

app.all('/api/*', (c) => c.json({ error: 'not_found', message: 'API route not found.' }, 404));

// Serve the SPA shell for any other GET path (e.g. /verify links or deep links).
app.get('*', async (c) => {
  const url = new URL(c.req.url);
  url.pathname = '/';
  url.search = '';
  return c.env.ASSETS.fetch(new Request(url.toString(), { method: 'GET', headers: c.req.raw.headers }));
});

app.notFound((c) => c.text('Not found', 404));

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runScheduledBriefing(env));
  },
} satisfies ExportedHandler<Env>;
