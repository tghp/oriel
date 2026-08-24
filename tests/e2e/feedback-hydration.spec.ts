import { test, expect, type Page } from '@playwright/test';
import { BASE_URL } from '../support/urls';
import { uniqueMarker } from '../support/markers';
import { wpCli } from '../support/wp';

/**
 * Feedback hydration on the uncached host — the half of ADR-0009 that has to
 * stay invisible.
 *
 * Where PHP serves the redirect target it renders the feedback itself, and
 * hydration must stand down completely: no second banner, no second fetch. The
 * recovery those specs' counterparts exercise lives in
 * fpc-query-insensitive.spec.ts, where a cache swallows the render.
 */

const FORM = 'form#oriel-form-kitchen_sink';
const NAME_INPUT = 'input[name="oriel[name]"]';
const EMAIL_INPUT = 'input[name="oriel[email]"]';
const EMAIL_ERROR = '.oriel-field__error[data-error-for="oriel_email"]';

const KITCHEN_SINK_CONFIRMATION =
  'Thanks — your kitchen_sink submission was received.';

/** The hydration endpoint, as it appears in a request URL. */
const FEEDBACK_ROUTE = '/oriel/v1/feedback';

/**
 * Record every hydration fetch the page makes, so a spec can assert none did.
 */
function watchFeedbackRequests(page: Page): string[] {
  const seen: string[] = [];

  page.on('request', (request) => {
    if (request.url().includes(FEEDBACK_ROUTE)) {
      seen.push(request.url());
    }
  });

  return seen;
}

test.describe('feedback hydration', () => {
  test('stands down when the server rendered the errors', async ({ page }) => {
    const marker = uniqueMarker('hydration-server-errors');
    const fetches = watchFeedbackRequests(page);

    await page.goto('/kitchen-sink/');
    await page.fill(NAME_INPUT, marker);
    await page.click(`${FORM} [type="submit"]`);

    await expect(page).toHaveURL(/oriel-errors=kitchen_sink/);
    await expect(page.locator(EMAIL_ERROR)).toHaveText('Email is required.');

    // The marker PHP stamps on its own render is what tells the client to
    // stay out of it.
    await expect(page.locator(FORM)).toHaveAttribute(
      'data-oriel-feedback',
      'errors',
    );
    await expect(page.locator('.oriel-form__message--error')).toHaveCount(1);
    await expect(page.locator(NAME_INPUT)).toHaveValue(marker);
    expect(fetches, 'no hydration fetch behind a server render').toEqual([]);
  });

  test('stands down when the server rendered the confirmation', async ({
    page,
  }) => {
    const marker = uniqueMarker('hydration-server-success');
    const fetches = watchFeedbackRequests(page);

    await page.goto('/kitchen-sink/');
    await page.fill(NAME_INPUT, marker);
    await page.fill(EMAIL_INPUT, `${marker}@example.test`);
    await page.click(`${FORM} [type="submit"]`);

    await expect(page).toHaveURL(/oriel-submitted=kitchen_sink/);
    await expect(page.locator(FORM)).toHaveAttribute(
      'data-oriel-feedback',
      'submitted',
    );

    // The confirmation is stateless — the endpoint returns it to anyone who
    // asks — so this is the flow a double render would actually show up in.
    await expect(page.locator('.oriel-form__message--success')).toHaveCount(1);
    await expect(page.locator('.oriel-form__message--success')).toHaveText(
      KITCHEN_SINK_CONFIRMATION,
    );
    expect(fetches, 'no hydration fetch behind a server render').toEqual([]);
  });

  test('a plain render carries no feedback marker', async ({ page }) => {
    // Without this the marker would be meaningless: it has to be absent
    // exactly when PHP rendered no feedback.
    await page.goto('/kitchen-sink/');

    expect(await page.locator(FORM).getAttribute('data-oriel-feedback')).toBeNull();
  });

  /**
   * Logged-in state is keyed by user ID, which the endpoint only sees if
   * WordPress kept the identity — and for cookie-authenticated REST that takes
   * the wp_rest nonce the form already renders. Without it core demotes the
   * request to user 0 and the state is invisible, exactly as issue #1 found
   * for AJAX submissions.
   */
  test('a logged-in hydration needs the wp_rest nonce to find its state', async ({
    page,
  }) => {
    const marker = uniqueMarker('hydration-logged-in');
    // A throwaway account, not admin: concurrent logins to one account race on
    // the session_tokens user meta and can clobber each other's session.
    const login = uniqueMarker('oriel-hydration-user').toLowerCase();
    wpCli([
      'user',
      'create',
      login,
      `${login}@example.test`,
      '--role=author',
      '--user_pass=password',
    ]);

    await page.goto('/wp-login.php');
    await page.fill('#user_login', login);
    await page.fill('#user_pass', 'password');
    await page.click('#wp-submit');
    await page.waitForURL(/wp-admin/);

    await page.goto('/kitchen-sink/');
    const restNonce = await page.locator('input[name="_wpnonce"]').inputValue();

    // Fail a submission without following the redirect, so the state is still
    // sitting there unconsumed for the endpoint to be asked about.
    const redirect = await page.request.post(`${BASE_URL}/kitchen-sink/`, {
      form: {
        oriel_form_id: 'kitchen_sink',
        'oriel[name]': marker,
        'oriel[email]': '',
        _oriel_tk: await page.locator('input[name="_oriel_tk"]').inputValue(),
        _oriel_nonce: await page
          .locator('input[name="_oriel_nonce"]')
          .inputValue(),
      },
      maxRedirects: 0,
    });
    expect(redirect.status()).toBe(302);

    const withoutNonce = await page.request.post(
      `${BASE_URL}/wp-json${FEEDBACK_ROUTE}`,
      { form: { oriel_form_id: 'kitchen_sink' } },
    );

    // Empty rather than an error: user 0 simply has no state, which the client
    // treats as nothing to do.
    expect((await withoutNonce.json()).errors).toEqual([]);

    const withNonce = await page.request.post(
      `${BASE_URL}/wp-json${FEEDBACK_ROUTE}`,
      { form: { oriel_form_id: 'kitchen_sink', _wpnonce: restNonce } },
    );
    const body = await withNonce.json();

    expect(body.errors).toEqual({ email: 'Email is required.' });
    expect(body.values.name).toBe(marker);
  });

  test('the endpoint refuses every method but POST', async ({ request }) => {
    // POST is the whole cache-bypass assumption the design rests on; a GET
    // route would be storable by exactly the caches this fix exists for.
    for (const method of ['get', 'put', 'delete', 'patch'] as const) {
      const response = await request[method](`${BASE_URL}/wp-json${FEEDBACK_ROUTE}`);
      expect(response.status(), `${method.toUpperCase()} is not routed`).toBe(404);
    }
  });

  test('the endpoint response is never cacheable', async ({ request }) => {
    const response = await request.post(`${BASE_URL}/wp-json${FEEDBACK_ROUTE}`, {
      form: { oriel_form_id: 'kitchen_sink' },
    });

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
  });

  test('an unknown form gets nothing back', async ({ request }) => {
    const response = await request.post(`${BASE_URL}/wp-json${FEEDBACK_ROUTE}`, {
      form: { oriel_form_id: uniqueMarker('not-a-form') },
    });

    expect(response.status()).toBe(404);
  });
});
