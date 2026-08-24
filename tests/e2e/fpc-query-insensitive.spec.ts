import {
  test,
  expect,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type Page,
  type PlaywrightWorkerArgs,
  type Response,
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
 * Full-page caching on a host whose cache key ignores the query string and
 * that does not bypass on one either (issue #7).
 *
 * Non-AJAX feedback is addressed entirely by query arg — `?oriel-errors` and
 * `?oriel-submitted`. Such a host answers both from its stored copy of the
 * bare page, so PHP never runs and the server render produces nothing. What
 * the visitor sees instead is feedback hydration: the browser's URL still
 * carries the query arg, and the bundled JS fetches the feedback and renders
 * it (issue #8, ADR-0009). These specs pin that recovery — and the cache
 * mechanics underneath it, which the fix deliberately does not change.
 *
 * Serial: the poisoning spec flushes this vhost's cache to get a cold key, and
 * a sibling warming it concurrently would defeat that. Only this file talks to
 * the query-insensitive vhost, so serialising it costs nothing elsewhere.
 */
test.describe.configure({ mode: 'serial' });

const KITCHEN_SINK_CONFIRMATION =
  'Thanks — your kitchen_sink submission was received.';
const KITCHEN_SINK_URL = `${QUERY_INSENSITIVE_URL}/kitchen-sink/`;

/** The `toggle` fixture form — rendered collapsed behind a toggle button. */
const TOGGLE_FORM = 'form#oriel-form-toggle';
const TOGGLE_CONFIRMATION = 'Thanks — your toggle submission was received.';

const FORM = 'form#oriel-form-kitchen_sink';
const NAME_INPUT = 'input[name="oriel[name]"]';
const EMAIL_INPUT = 'input[name="oriel[email]"]';
const EMAIL_ERROR = '.oriel-field__error[data-error-for="oriel_email"]';

/** The hydration endpoint, as it appears in a request URL. */
const FEEDBACK_ROUTE = '/oriel/v1/feedback';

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

/**
 * A real browser sitting on the kitchen sink form, with the bare page warmed
 * first so the post-submit redirect is guaranteed to land on a cache HIT.
 *
 * Hydration is client-side, so these specs need a browser rather than the
 * request contexts the cache-mechanics specs use.
 */
async function openWarmKitchenSink(
  browser: Browser,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: QUERY_INSENSITIVE_URL });

  expect(cacheStatus(await warmUntilHit(context.request, KITCHEN_SINK_URL))).toBe(
    'HIT',
  );

  const page = await context.newPage();
  await page.goto('/kitchen-sink/');

  return { context, page };
}

/**
 * Submit a form and hand back the document response for the redirect target
 * named by `queryArg` — the response whose cache status is the whole point.
 */
async function submitAndCaptureRedirect(
  page: Page,
  form: string,
  queryArg: string,
): Promise<Response> {
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().includes(queryArg) &&
        candidate.request().resourceType() === 'document',
    ),
    page.click(`${form} [type="submit"]`),
  ]);

  return response;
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
   * The mechanics the two feedback specs below rest on, kept out of them on
   * purpose so that what changed and what didn't stay separable.
   *
   * The cache half is unchanged by the fix — the redirect target is still a
   * HIT and PHP still never runs for it. What changed is where the feedback
   * comes from: an out-of-band POST that nothing caches, which consumes the
   * state the pre-fix behaviour left sitting there until it expired.
   */
  test('the cached redirect target is hydrated over the feedback endpoint', async ({
    browser,
  }) => {
    const marker = uniqueMarker('qi-hydration');
    const { context, page } = await openWarmKitchenSink(browser);

    await page.fill(NAME_INPUT, marker);

    const [redirect, feedback] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url().includes('oriel-errors=kitchen_sink') &&
          candidate.request().resourceType() === 'document',
      ),
      page.waitForResponse((candidate) =>
        candidate.url().includes(FEEDBACK_ROUTE),
      ),
      page.click(`${FORM} [type="submit"]`),
    ]);

    // The document is still the stored copy of the bare page: PHP did not run
    // for it, and it carries none of the visitor's submission.
    expect(cacheStatus(redirect)).toBe('HIT');
    expect(await redirect.text()).not.toContain(marker);

    // So the feedback arrives out of band, over a method no cache stores, in a
    // response no cache may store either.
    expect(feedback.request().method()).toBe('POST');
    expect((await feedback.allHeaders())['cache-control']).toContain('no-store');

    await expect(page.locator(EMAIL_ERROR)).toHaveText('Email is required.');

    // Validation failed, so nothing was stored — the pipeline halted correctly.
    expect(findSubmissionMeta('_oriel_name', marker)).toBeNull();

    // Read once, whoever reads it: hydration consumed the transient and
    // expired the token, so the state is gone rather than left to time out.
    expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain(
      STATE_COOKIE,
    );

    await page.reload();

    await expect(page.locator(NAME_INPUT)).toHaveValue('');
    await expect(page.locator(EMAIL_ERROR)).toHaveText('');
    await expect(page.locator('.oriel-form__message--error')).toHaveCount(0);

    await context.close();
  });

  test('non-AJAX validation errors survive the redirect back', async ({
    browser,
  }) => {
    const marker = uniqueMarker('qi-errors');
    const { context, page } = await openWarmKitchenSink(browser);

    await page.fill(NAME_INPUT, marker);
    const redirect = await submitAndCaptureRedirect(
      page,
      FORM,
      'oriel-errors=kitchen_sink',
    );

    // The feedback below is worth nothing unless the page carrying it really
    // did come from cache.
    expect(cacheStatus(redirect)).toBe('HIT');

    await expect(page.locator('.oriel-form__message--error')).toBeVisible();
    await expect(page.locator(EMAIL_ERROR)).toHaveText('Email is required.');
    await expect(page.locator(NAME_INPUT)).toHaveValue(marker);

    await context.close();
  });

  test('non-AJAX confirmation survives the redirect back', async ({
    browser,
  }) => {
    const marker = uniqueMarker('qi-submitted');
    const email = 'qi-submitted@example.test';
    const { context, page } = await openWarmKitchenSink(browser);

    await page.fill(NAME_INPUT, marker);
    await page.fill(EMAIL_INPUT, email);
    const redirect = await submitAndCaptureRedirect(
      page,
      FORM,
      'oriel-submitted=kitchen_sink',
    );

    expect(cacheStatus(redirect)).toBe('HIT');

    // The submission itself was never at risk under this configuration — only
    // the feedback UI was. Asserted here because it is the claim the spec
    // rests on.
    const meta = findSubmissionMeta('_oriel_name', marker);
    expect(meta).not.toBeNull();
    expect(meta?.['_oriel_email']).toBe(email);

    await expect(page.locator('.oriel-form__message--success')).toHaveText(
      KITCHEN_SINK_CONFIRMATION,
    );

    await context.close();
  });

  /**
   * The feedback query args drive two client behaviours that have to compose:
   * scroll-to-form (which expands a `hide`-wrapped form) and hydration. On a
   * cached redirect target the confirmation only becomes visible if both run.
   */
  test('hydrated feedback lands inside a form the scroll handler expanded', async ({
    browser,
  }) => {
    const marker = uniqueMarker('qi-toggle');
    const context = await browser.newContext({ baseURL: QUERY_INSENSITIVE_URL });

    expect(
      cacheStatus(
        await warmUntilHit(context.request, `${QUERY_INSENSITIVE_URL}/toggle/`),
      ),
    ).toBe('HIT');

    const page = await context.newPage();
    await page.goto('/toggle/');
    await page.click('button.oriel-form__toggle');
    await page.fill('input[name="oriel[marker]"]', marker);

    const redirect = await submitAndCaptureRedirect(
      page,
      TOGGLE_FORM,
      'oriel-submitted=toggle',
    );

    expect(cacheStatus(redirect)).toBe('HIT');

    await expect(page.locator('button.oriel-form__toggle')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.locator('.oriel-form__message--success')).toBeVisible();
    await expect(page.locator('.oriel-form__message--success')).toHaveText(
      TOGGLE_CONFIRMATION,
    );

    await context.close();
  });
});
