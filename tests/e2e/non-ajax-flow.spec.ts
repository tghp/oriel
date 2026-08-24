import { test, expect } from '@playwright/test';
import { uniqueMarker } from '../support/markers';
import { wpCli } from '../support/wp';
import { STATE_COOKIE } from '../support/cookies';

const FORM = 'form#oriel-form-kitchen_sink';
const NAME_INPUT = 'input[name="oriel[name]"]';
const EMAIL_ERROR = '.oriel-field__error[data-error-for="oriel_email"]';

test.describe('non-ajax submission flow', () => {
  test('validation errors redirect back and repopulate values', async ({
    page,
  }) => {
    const marker = `e2e-${Date.now()}`;

    await page.goto('/kitchen-sink/');
    // Fill only the name; leave the required email empty to force a
    // validation error.
    await page.fill(NAME_INPUT, marker);
    await page.click(`${FORM} [type="submit"]`);

    await expect(page).toHaveURL(/oriel-errors=kitchen_sink/);
    await expect(page.locator('.oriel-form__message--error')).toBeVisible();
    // Error state repopulates the submitted value after the redirect.
    await expect(page.locator(NAME_INPUT)).toHaveValue(marker);
    await expect(page.locator(EMAIL_ERROR)).toHaveText('Email is required.');
  });

  test('error state is read once — reloading shows a plain form', async ({
    page,
    context,
  }) => {
    const marker = uniqueMarker('non-ajax-read-once');

    await page.goto('/kitchen-sink/');
    await page.fill(NAME_INPUT, marker);
    await page.click(`${FORM} [type="submit"]`);
    await expect(page.locator(NAME_INPUT)).toHaveValue(marker);

    // The render consumed the state and expired its cookie, so the browser
    // has nothing left to present.
    expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain(
      STATE_COOKIE,
    );

    await page.reload();

    await expect(page.locator(NAME_INPUT)).toHaveValue('');
    await expect(page.locator(EMAIL_ERROR)).toHaveText('');
    // The banner is driven by ?oriel-errors alone, so it survives the reload.
    await expect(page.locator('.oriel-form__message--error')).toBeVisible();
  });

  test('logged-in errors repopulate from the user-keyed state, with no cookie', async ({
    page,
    context,
  }) => {
    const marker = uniqueMarker('non-ajax-logged-in');
    // A throwaway account, not admin: concurrent logins to one account race on
    // the session_tokens user meta and can clobber each other's session.
    const login = uniqueMarker('oriel-state-user').toLowerCase();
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
    // The nonce only renders for logged-in users — proof this is one.
    await expect(page.locator('input[name="_oriel_nonce"]')).toBeAttached();

    await page.fill(NAME_INPUT, marker);
    await page.click(`${FORM} [type="submit"]`);

    await expect(page).toHaveURL(/oriel-errors=kitchen_sink/);
    await expect(page.locator(NAME_INPUT)).toHaveValue(marker);
    await expect(page.locator(EMAIL_ERROR)).toHaveText('Email is required.');

    // The user-ID key needs no cookie of Oriel's.
    expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain(
      STATE_COOKIE,
    );
  });
});
