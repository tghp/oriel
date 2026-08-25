import { test, expect } from '@playwright/test';
import { uniqueMarker } from '../support/markers';
import { createThrowawayUser, login } from '../support/login';
import { STATE_COOKIE } from '../support/cookies';
import { expectScrolledToForm, giveScrollHeadroom } from '../support/scroll';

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

  /**
   * The banner's default shape (issue #13): a non-compat form gained the <p>
   * wrapper and nothing else — no extra classes, no id. Only compat mode adds
   * those, and this is the guard that it stayed opt-in.
   */
  test('error banner wraps its text in a <p> and takes on nothing else', async ({
    page,
  }) => {
    await page.goto('/kitchen-sink/');
    await page.click(`${FORM} [type="submit"]`);
    await expect(page).toHaveURL(/oriel-errors=kitchen_sink/);

    const banner = page.locator('.oriel-form__message--error');
    await expect(banner).toHaveAttribute(
      'class',
      'oriel-form__message oriel-form__message--error',
    );
    expect(await banner.getAttribute('id')).toBeNull();
    await expect(banner.locator('> p')).toHaveText(
      'There were errors with your submission. Please correct them and try again.',
    );
  });

  /**
   * The control for the compat spec's scroll case (issue #14): oriel.js
   * scrolls back to the form after the error redirect. Compat mode empties the
   * wrapper id, so this only stayed true because the lookup moved to the
   * data-oriel-form-wrapper marker — and that only means something if the
   * plain form scrolls too.
   */
  test('a failed submit scrolls back to the form', async ({ page }) => {
    await giveScrollHeadroom(page);

    await page.goto('/kitchen-sink/');
    await page.click(`${FORM} [type="submit"]`);
    await expect(page).toHaveURL(/oriel-errors=kitchen_sink/);

    await expectScrolledToForm(page);
  });

  /**
   * The wrapper lookup takes a form id straight from the feedback query arg, so
   * a hostile value must not be able to break oriel.js. It resolves the wrapper
   * by comparing attribute values rather than building a selector, because a
   * stray quote in a selector throws and would take the rest of init() —
   * toggles, AJAX binding, has-value — down with it.
   */
  test('a malformed feedback query arg leaves the page scripts working', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto('/kitchen-sink/?oriel-errors="');

    // has-value binding is registered after the wrapper lookup, so it only
    // responds here if init() got all the way through.
    await page.fill(NAME_INPUT, 'still-alive');
    await expect(page.locator(NAME_INPUT)).toHaveClass(/oriel-has-value/);

    expect(pageErrors).toEqual([]);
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

    await login(page, createThrowawayUser('oriel-state-user'));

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
