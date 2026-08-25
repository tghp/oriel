import { test, expect, type Page } from '@playwright/test';
import { createThrowawayUser, login } from '../support/login';

/**
 * Two Oriel forms on one page must not emit the same id twice (#6). The
 * fixture page pairs kitchen_sink with security_min — their field ids are
 * disjoint — so the only markup both forms share is the security fields, and
 * a failure here is about those and not about the field ids tracked in #4.
 *
 * Nonces render for logged-in users only (ADR-0006), which is exactly when the
 * duplicate ids appeared, so these assertions run as a real user.
 */

const PAGE_URL = '/two-forms/';
const KITCHEN_SINK = 'form#oriel-form-kitchen_sink';
const SECURITY_MIN = 'form#oriel-form-security_min';

/** Every id attribute inside Oriel's own markup, in document order. */
function collectElementIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.oriel-form')].flatMap((wrapper) =>
      [wrapper, ...wrapper.querySelectorAll('[id]')]
        .map((el) => el.id)
        .filter(Boolean),
    ),
  );
}

test.describe('two forms on one page', () => {
  test('logged-in render has no duplicate ids in the form markup', async ({
    page,
  }) => {
    await login(page, createThrowawayUser('oriel-dup-ids'));
    await page.goto(PAGE_URL);

    // Proof the render is the logged-in one, i.e. nonces are present.
    await expect(
      page.locator(`${KITCHEN_SINK} input[name="_oriel_nonce"]`),
    ).toBeAttached();
    await expect(
      page.locator(`${SECURITY_MIN} input[name="_oriel_nonce"]`),
    ).toBeAttached();

    const ids = await collectElementIds(page);
    const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);

    expect(duplicates).toEqual([]);
  });

  test('anonymous render has no duplicate ids and no nonces at all', async ({
    page,
  }) => {
    await page.goto(PAGE_URL);

    // ADR-0006: guests get no nonce, so pages stay cacheable — the collision
    // this issue fixes never existed for them, and must not appear now.
    await expect(page.locator('input[name="_oriel_nonce"]')).toHaveCount(0);
    await expect(page.locator('input[name="_wpnonce"]')).toHaveCount(0);

    const ids = await collectElementIds(page);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  test('nonce inputs are form-scoped by id and shared by name', async ({
    page,
  }) => {
    await login(page, createThrowawayUser('oriel-dup-ids'));
    await page.goto(PAGE_URL);

    // The names are the contract FormRenderer::renderSecurityFields() explains;
    // only the ids carry the form id.
    for (const [form, formId] of [
      [KITCHEN_SINK, 'kitchen_sink'],
      [SECURITY_MIN, 'security_min'],
    ] as const) {
      await expect(
        page.locator(`${form} input[name="_oriel_nonce"]`),
      ).toHaveAttribute('id', `_oriel_nonce_${formId}`);
      await expect(
        page.locator(`${form} input[name="_wpnonce"]`),
      ).toHaveAttribute('id', `_wpnonce_${formId}`);

      // The referer field wp_nonce_field() used to emit stays put.
      await expect(
        page.locator(`${form} input[name="_wp_http_referer"]`),
      ).toBeAttached();
    }
  });
});
