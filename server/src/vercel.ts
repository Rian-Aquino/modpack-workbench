import { join } from 'node:path';

// the build puts the Workbench Sync .jar next to the function bundle
process.env.SYNC_JAR ??= join(import.meta.dirname, 'workbench-sync.jar');

const { app } = await import('./app.ts');

/**
 * Vercel function: the whole API (the site is static; migrations run in the build). The route sends /api/<path> here
 * as /api?__path=<path>; the original path is put back before Hono sees the request.
 */
export default {
  fetch(request: Request) {
    const url = new URL(request.url);
    const path = url.searchParams.get('__path');
    if (path !== null && (url.pathname === '/api' || url.pathname === '/api/')) {
      url.searchParams.delete('__path');
      url.pathname = `/api/${path}`;
      request = new Request(url, request);
    }
    return app.fetch(request);
  },
};
