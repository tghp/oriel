import { test, expect, type Page } from '@playwright/test';
import { uniqueMarker } from '../support/markers';

/**
 * The `oriel:success` DOM event: oriel.js dispatches it on the <form> after a
 * successful AJAX submission, bubbling, with `detail.formId`. It is a public
 * contract (docs/hooks.md, "JavaScript events"), so sites can track
 * conversions off it.
 *
 * The listener sits on `document`, so every assertion also proves the event
 * bubbles. It records into sessionStorage rather than a window global so a
 * record survives the AJAX redirect path's navigation.
 */

const SUBMIT_ENDPOINT = '/oriel/v1/submit';
const STORAGE_KEY = 'oriel-success-events';

type RecordedEvent = { formId: string; targetIsForm: boolean };

async function recordSuccessEvents(page: Page) {
  await page.addInitScript((key) => {
    document.addEventListener('oriel:success', (e) => {
      const events: RecordedEvent[] = JSON.parse(
        sessionStorage.getItem(key) ?? '[]',
      );
      // DOM typings know nothing of Oriel's event, so its detail is cast here.
      const { detail } = e as CustomEvent<{ formId: string }>;
      events.push({
        formId: detail.formId,
        targetIsForm: e.target instanceof HTMLFormElement,
      });
      sessionStorage.setItem(key, JSON.stringify(events));
    });
  }, STORAGE_KEY);
}

function recordedEvents(page: Page): Promise<RecordedEvent[]> {
  return page.evaluate((key) => {
    const events: RecordedEvent[] = JSON.parse(
      sessionStorage.getItem(key) ?? '[]',
    );
    return events;
  }, STORAGE_KEY);
}

function submitResponse(page: Page) {
  return page.waitForResponse(
    (r) => r.url().includes(SUBMIT_ENDPOINT) && r.request().method() === 'POST',
  );
}

test.beforeEach(async ({ page }) => {
  await recordSuccessEvents(page);
});

test('a successful AJAX submission dispatches one oriel:success on the form', async ({
  page,
}) => {
  await page.goto('/security-min-ajax/');
  const form = page.locator('form#oriel-form-security_min_ajax');
  await form.locator('#oriel_marker').fill(uniqueMarker('success-event'));

  const [response] = await Promise.all([
    submitResponse(page),
    form.locator('[type="submit"]').click(),
  ]);
  expect(response.status()).toBe(200);

  // The event fires after the banner is shown.
  await expect(page.locator('.oriel-form__message--success')).toBeVisible();

  expect(await recordedEvents(page)).toEqual([
    { formId: 'security_min_ajax', targetIsForm: true },
  ]);
});

test('a second successful submission dispatches a second event', async ({
  page,
}) => {
  await page.goto('/security-min-ajax/');
  const form = page.locator('form#oriel-form-security_min_ajax');

  for (const n of [1, 2]) {
    await form.locator('#oriel_marker').fill(uniqueMarker(`success-event-${n}`));
    await Promise.all([
      submitResponse(page),
      form.locator('[type="submit"]').click(),
    ]);
    await expect(page.locator('.oriel-form__message--success')).toBeVisible();
    await expect.poll(async () => (await recordedEvents(page)).length).toBe(n);
  }
});

test('a validation failure dispatches no event', async ({ page }) => {
  await page.goto('/security-min-ajax/');
  const form = page.locator('form#oriel-form-security_min_ajax');

  const [response] = await Promise.all([
    submitResponse(page),
    form.locator('[type="submit"]').click(),
  ]);
  expect(response.status()).toBe(422);

  await expect(page.locator('.oriel-form__message--error')).toBeVisible();
  expect(await recordedEvents(page)).toEqual([]);
});

test('a security rejection dispatches no event', async ({ page }) => {
  // A minimum fill time no test can meet: the timing check rejects.
  await page.setExtraHTTPHeaders({
    'X-Oriel-Test': JSON.stringify({ min_time: 3600 }),
  });
  await page.goto('/security-min-ajax/');
  const form = page.locator('form#oriel-form-security_min_ajax');
  await form.locator('#oriel_marker').fill(uniqueMarker('success-event-sec'));

  const [response] = await Promise.all([
    submitResponse(page),
    form.locator('[type="submit"]').click(),
  ]);
  expect(response.ok()).toBe(false);

  await expect(page.locator('.oriel-form__message--error')).toBeVisible();
  expect(await recordedEvents(page)).toEqual([]);
});

test('a network failure dispatches no event', async ({ page }) => {
  await page.route(`**${SUBMIT_ENDPOINT}*`, (route) => route.abort());
  await page.goto('/security-min-ajax/');
  const form = page.locator('form#oriel-form-security_min_ajax');
  await form.locator('#oriel_marker').fill(uniqueMarker('success-event-net'));

  await form.locator('[type="submit"]').click();

  await expect(page.locator('.oriel-form__message--error')).toHaveText(
    'An error occurred. Please try again.',
  );
  expect(await recordedEvents(page)).toEqual([]);
});

test('on a redirect, the event fires before navigation', async ({ page }) => {
  await page.goto('/redirect-form-ajax/');
  const form = page.locator('form#oriel-form-redirect_form_ajax');
  await form.locator('#oriel_marker').fill(uniqueMarker('success-event-redir'));

  await form.locator('[type="submit"]').click();
  await expect(page).toHaveURL(/\/redirect-target\/$/);

  // Recorded on the form's page, read back on the target page.
  expect(await recordedEvents(page)).toEqual([
    { formId: 'redirect_form_ajax', targetIsForm: true },
  ]);
});
