import {
  test,
  expect,
  type APIRequestContext,
  type APIResponse,
  type PlaywrightWorkerArgs,
} from '@playwright/test';
import {
  CACHED_PORT,
  CACHED_URL,
  QUERY_INSENSITIVE_PORT,
  QUERY_INSENSITIVE_URL,
} from '../support/urls';
import { uniqueMarker } from '../support/markers';
import { findSubmissionMeta } from '../support/wp';
import { timingToken } from '../support/html';
import { STATE_COOKIE, setCookieHeaders } from '../support/cookies';
import {
  cacheStatus,
  flushQueryInsensitiveCache,
  warmUntilHit,
} from '../support/cache';

/**
 * Issue #7 probe: full-page caching on a host whose cache key ignores the
 * query string and that does not bypass on one either.
 *
 * Non-AJAX feedback is addressed entirely by query arg — `?oriel-errors` and
 * `?oriel-submitted`. Such a host answers both from the stored copy of the
 * bare page, PHP never runs, and the feedback UI is lost. These specs pin what
 * actually happens; they deliberately contain no fix.
 *
 * Serial: the poisoning spec flushes this vhost's cache to get a cold key, and
 * a sibling warming it concurrently would defeat that. Only this file talks to
 * the query-insensitive vhost, so serialising it costs nothing elsewhere.
 */
test.describe.configure({ mode: 'serial' });

const KITCHEN_SINK_CONFIRMATION =
  'Thanks — your kitchen_sink submission was received.';
const KITCHEN_SINK_URL = `${QUERY_INSENSITIVE_URL}/kitchen-sink/`;

/**
 * POST kitchen_sink to the query-insensitive vhost and stop at the 302, so the
 * redirect itself can be inspected. Omit `email` to force a validation error.
 */
async function postKitchenSink(
  api: APIRequestContext,
  fields: { name: string; email: string },
): Promise<APIResponse> {
  const rendered = await api.get('/kitchen-sink/');
  const token = timingToken(await rendered.text());
  expect(token, 'render carries a timing token').toBeTruthy();

  return api.post('/kitchen-sink/', {
    form: {
      oriel_form_id: 'kitchen_sink',
      'oriel[name]': fields.name,
      'oriel[email]': fields.email,
      _oriel_tk: token!,
    },
    maxRedirects: 0,
  });
}

/** A request context bound to the query-insensitive vhost, cookies and all. */
function queryInsensitiveContext(
  playwright: PlaywrightWorkerArgs['playwright'],
): Promise<APIRequestContext> {
  return playwright.request.newContext({ baseURL: QUERY_INSENSITIVE_URL });
}

test.describe('full-page caching — query-insensitive cache key', () => {
  /**
   * First in the file on purpose. This is the security half of #7, and serial
   * mode skips whatever follows a failure — so it must never be the spec that
   * gets skipped.
   */
  test('an error render is never stored under the bare page key', async ({
    playwright,
  }) => {
    const marker = uniqueMarker('qi-no-poison');
    const api = await queryInsensitiveContext(playwright);

    // Fail a submission to earn a real state cookie. The POST bypasses the
    // cache; the token GET before it warms the bare page, which the flush
    // below then clears.
    const redirect = await postKitchenSink(api, { name: marker, email: '' });
    expect(redirect.status()).toBe(302);
    expect(redirect.headers()['location']).toContain('oriel-errors=kitchen_sink');

    flushQueryInsensitiveCache();

    // Cold key, so PHP runs and the visitor sees their own errors.
    const errorPage = await api.get('/kitchen-sink/?oriel-errors=kitchen_sink');
    const errorHtml = await errorPage.text();
    expect(cacheStatus(errorPage)).toBe('MISS');
    expect(errorHtml).toContain(`value="${marker}"`);
    expect(errorHtml).toContain('Email is required.');

    // The two things that stop nginx storing it: nocache_headers() from
    // ErrorState::consumeRequestState, and the Set-Cookie expiring the token.
    expect(errorPage.headers()['cache-control']).toContain('no-store');
    expect(
      setCookieHeaders(errorPage).some((cookie) =>
        cookie.startsWith(`${STATE_COOKIE}=`),
      ),
      'the error render expires the state cookie it consumed',
    ).toBe(true);

    // The next visitor asking for the bare page must not be handed that render.
    // A MISS is itself part of the proof: nothing was stored to hit.
    const bare = await queryInsensitiveContext(playwright);
    const barePage = await bare.get('/kitchen-sink/');
    const bareHtml = await barePage.text();

    expect(cacheStatus(barePage)).toBe('MISS');
    expect(bareHtml).not.toContain(marker);
    expect(bareHtml).not.toContain('Email is required.');

    await bare.dispose();
    await api.dispose();
  });

  test('keeps its own cache entries, separate from the cached vhost', async ({
    request,
  }) => {
    const queryInsensitive = await warmUntilHit(request, KITCHEN_SINK_URL);
    const cached = await warmUntilHit(request, `${CACHED_URL}/kitchen-sink/`);

    expect(cacheStatus(queryInsensitive)).toBe('HIT');
    expect(cacheStatus(cached)).toBe('HIT');

    // WP_HOME follows the request host, so every absolute URL in a stored copy
    // names the port it was rendered for. Each vhost serving its own port back
    // is proof the two zones/paths are not sharing entries — which a $uri key
    // plus $host (port-stripped) would otherwise cause.
    const queryInsensitiveHtml = await queryInsensitive.text();
    const cachedHtml = await cached.text();

    expect(queryInsensitiveHtml).toContain(`localhost:${QUERY_INSENSITIVE_PORT}`);
    expect(queryInsensitiveHtml).not.toContain(`localhost:${CACHED_PORT}`);
    expect(cachedHtml).toContain(`localhost:${CACHED_PORT}`);
    expect(cachedHtml).not.toContain(`localhost:${QUERY_INSENSITIVE_PORT}`);

    // And the configurations really do differ: an unknown query arg is a
    // bypass on the cached vhost and invisible to the query-insensitive one.
    const probe = uniqueMarker('qi-probe');
    const onQueryInsensitive = await request.get(
      `${KITCHEN_SINK_URL}?cb=${probe}`,
    );
    const onCached = await request.get(
      `${CACHED_URL}/kitchen-sink/?cb=${probe}`,
    );

    expect(cacheStatus(onQueryInsensitive)).toBe('HIT');
    expect(cacheStatus(onCached)).toBe('BYPASS');
  });

  /**
   * Today's mechanics, kept out of the two test.fail() specs below on purpose.
   *
   * Assertions that pin the *broken* behaviour cannot live inside a test.fail()
   * — a fix that changed them would keep the test failing, test.fail() would
   * keep reporting green, and the "this now passes, drop the annotation"
   * signal would be lost. This spec is the one that must be revisited when the
   * fix lands; the two below must simply start passing.
   */
  test('the redirect target is answered from cache, leaving the state unread', async ({
    playwright,
  }) => {
    const marker = uniqueMarker('qi-state-unread');
    const api = await queryInsensitiveContext(playwright);

    expect(cacheStatus(await warmUntilHit(api, '/kitchen-sink/'))).toBe('HIT');

    // PHP does run for the POST — it stores the state and hands back a cookie.
    const redirect = await postKitchenSink(api, { name: marker, email: '' });
    expect(redirect.status()).toBe(302);
    expect(
      setCookieHeaders(redirect).some((cookie) =>
        cookie.startsWith(`${STATE_COOKIE}=`),
      ),
      'the 302 carries the state cookie',
    ).toBe(true);

    // Validation failed, so nothing is stored — the pipeline halted correctly.
    expect(findSubmissionMeta('_oriel_name', marker)).toBeNull();

    // The cached bare page answers, so nothing clears the state cookie: the
    // token and its transient just expire on ErrorState::TTL, unread.
    const errorPage = await api.get(redirect.headers()['location']);
    expect(cacheStatus(errorPage)).toBe('HIT');
    expect(setCookieHeaders(errorPage)).toEqual([]);

    await api.dispose();
  });

  /**
   * Issue #7's error half. Asserts only the feedback a visitor should see,
   * which this cache configuration does not deliver — hence test.fail().
   * Remove the annotation when the fix lands; Playwright will demand it.
   */
  test.fail('non-AJAX validation errors survive the redirect back', async ({
    playwright,
  }) => {
    const marker = uniqueMarker('qi-errors');
    const api = await queryInsensitiveContext(playwright);

    expect(cacheStatus(await warmUntilHit(api, '/kitchen-sink/'))).toBe('HIT');

    const redirect = await postKitchenSink(api, { name: marker, email: '' });
    const location = redirect.headers()['location'];
    expect(location).toContain('oriel-errors=kitchen_sink');

    const html = await (await api.get(location)).text();

    expect(html).toContain('oriel-form__message--error');
    expect(html).toContain('Email is required.');
    expect(html).toContain(`value="${marker}"`);

    await api.dispose();
  });

  /**
   * Issue #7's success half — same annotation, same removal-on-fix. The
   * submission itself completing (only the feedback UI is at risk) is asserted
   * here rather than in a sibling: it is the whole claim the spec rests on.
   */
  test.fail('non-AJAX confirmation survives the redirect back', async ({
    playwright,
  }) => {
    const marker = uniqueMarker('qi-submitted');
    const email = 'qi-submitted@example.test';
    const api = await queryInsensitiveContext(playwright);

    expect(cacheStatus(await warmUntilHit(api, '/kitchen-sink/'))).toBe('HIT');

    const redirect = await postKitchenSink(api, { name: marker, email });
    const location = redirect.headers()['location'];
    expect(location).toContain('oriel-submitted=kitchen_sink');

    const meta = findSubmissionMeta('_oriel_name', marker);
    expect(meta).not.toBeNull();
    expect(meta?.['_oriel_email']).toBe(email);

    expect(await (await api.get(location)).text()).toContain(
      KITCHEN_SINK_CONFIRMATION,
    );

    await api.dispose();
  });
});
