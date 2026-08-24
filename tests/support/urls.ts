export const HTTP_PORT = process.env.ORIEL_HTTP_PORT ?? '8788';
export const CACHED_PORT = process.env.ORIEL_HTTP_CACHED_PORT ?? '8789';
export const MAILPIT_PORT = process.env.ORIEL_MAILPIT_PORT ?? '8790';
/** The cached vhost whose cache key ignores the query string (issue #7). */
export const QUERY_INSENSITIVE_PORT =
  process.env.ORIEL_HTTP_QUERY_INSENSITIVE_PORT ?? '8791';

export const BASE_URL = `http://localhost:${HTTP_PORT}`;
export const CACHED_URL = `http://localhost:${CACHED_PORT}`;
export const MAILPIT_URL = `http://localhost:${MAILPIT_PORT}`;
export const QUERY_INSENSITIVE_URL = `http://localhost:${QUERY_INSENSITIVE_PORT}`;
