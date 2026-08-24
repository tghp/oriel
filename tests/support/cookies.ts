import type { APIResponse } from '@playwright/test';

/**
 * ErrorState::COOKIE_NAME — the one cookie Oriel sets, and the one it asks
 * caching hosts to allowlist.
 */
export const STATE_COOKIE = 'oriel_state';

/** Every Set-Cookie on a response, one entry per cookie. */
export function setCookieHeaders(response: APIResponse): string[] {
  return response
    .headersArray()
    .filter((header) => header.name.toLowerCase() === 'set-cookie')
    .map((header) => header.value);
}
