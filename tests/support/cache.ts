import type { APIRequestContext, APIResponse } from '@playwright/test';
import { compose } from './compose';

/** fastcgi_cache_path of the query-insensitive vhost (QUERY_INSENSITIVE_URL). */
const QUERY_INSENSITIVE_CACHE_PATH = '/var/cache/nginx/oriel-query-insensitive';

/**
 * The X-Cache-Status a cached vhost stamped on a response, or '' if it didn't
 * (nginx omits the header on POSTs — fastcgi_cache_methods is GET/HEAD, so
 * $upstream_cache_status never gets set). Takes anything with headers, so it
 * reads both API responses and navigation ones.
 */
export function cacheStatus(response: {
  headers(): Record<string, string>;
}): string {
  return response.headers()['x-cache-status'] ?? '';
}

/**
 * GET `url` until nginx answers it from cache, returning the last response.
 * Sibling specs share these URLs, so MISS/EXPIRED rounds are tolerated — but
 * the loop can also give up, so callers must assert on cacheStatus() rather
 * than assume a HIT.
 */
export async function warmUntilHit(
  request: APIRequestContext,
  url: string,
): Promise<APIResponse> {
  let response!: APIResponse;

  for (let attempt = 0; attempt < 10; attempt++) {
    response = await request.get(url);

    if (cacheStatus(response) === 'HIT') {
      break;
    }
  }

  return response;
}

/**
 * Empty the query-insensitive vhost's FastCGI cache, and only that one.
 *
 * No `nginx -s reload` (unlike `npm run env:flush-cache`): a reload re-inits
 * every zone, so the sibling cached vhost would miss until its cache loader
 * caught up and any FPC spec running in parallel would go flaky. Deleting the
 * files alone is enough — nginx treats an entry whose file has vanished as a
 * miss and re-fetches.
 */
export function flushQueryInsensitiveCache(): void {
  compose([
    'exec',
    '-T',
    'nginx',
    'sh',
    '-c',
    `rm -rf ${QUERY_INSENSITIVE_CACHE_PATH}/*`,
  ]);
}
