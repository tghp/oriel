import { test, expect, type Locator, type Page } from '@playwright/test';
import { uniqueMarker } from '../support/markers';
import { createThrowawayUser, login } from '../support/login';
import { createSubmission, findSubmissionId } from '../support/wp';

/**
 * The submission viewer on the oriel_submission edit screen (issue #11).
 *
 * Verified contracts (from plugin source):
 * - Meta box id `oriel_submission_data`, titled "Submission Data", normal
 *   context at high priority.
 * - Known fields render first in definition order, one `table.oriel-submission`
 *   per group; the field ID sits in a `.description` span inside the `<th>`.
 * - Values come from FieldInterface::displayValue() as plain text and are
 *   escaped here (ADR-0010); newlines survive via `white-space: pre-wrap` in
 *   assets/admin.css, which is why innerText assertions can see them.
 * - Meta matching no field lands in a second, "Unrecognized data" table;
 *   `_oriel_do_not_delete` is a control flag and never appears at all.
 *
 * Every test creates its own administrator: the submission CPT is
 * `capability_type => page`, so viewing needs edit_pages, and concurrent logins
 * to one shared account race on session_tokens.
 */

type ViewerRow = { label: string; field: string; value: string };

/** Log in as a fresh administrator and open a submission's edit screen. */
async function openSubmission(page: Page, postId: number): Promise<Locator> {
  await login(page, createThrowawayUser('viewer', 'administrator'));
  await page.goto(`/wp-admin/post.php?post=${postId}&action=edit`);

  return page.locator('#oriel_submission_data');
}

/**
 * Read one group's rows. `nth` picks the group: 0 is the known fields when any
 * exist, otherwise the unrecognized ones.
 */
async function readRows(box: Locator, nth = 0): Promise<ViewerRow[]> {
  const rows = box.locator('table.oriel-submission').nth(nth).locator('tbody tr');
  const out: ViewerRow[] = [];

  for (let i = 0; i < (await rows.count()); i++) {
    const row = rows.nth(i);
    const heading = row.locator('th');
    const fieldId = heading.locator('.description');
    const field = (await fieldId.count()) ? await fieldId.innerText() : '';

    out.push({
      label: (await heading.innerText()).replace(field, '').trim(),
      field: field.trim(),
      // innerText, not textContent: it reflects pre-wrap, so a textarea's
      // newlines only show up here when the stylesheet actually loaded.
      value: (await row.locator('td').innerText()).trim(),
    });
  }

  return out;
}

test.describe('a submitted form', () => {
  test('renders every field in definition order with its label, ID and display value', async ({
    page,
  }) => {
    const marker = uniqueMarker('viewer-submitted');

    await page.goto('/kitchen-sink/');
    const form = page.locator('form#oriel-form-kitchen_sink');
    await form.locator('#oriel_name').fill(marker);
    await form.locator('#oriel_email').fill(`${marker}@example.com`);
    await form.locator('#oriel_message').fill('First line\nSecond line');
    await form.locator('#oriel_agree').check();
    await form.locator('#oriel_topic').selectOption('support');
    await form.locator('#oriel_contact_method_phone').check();
    await form.locator('[type="submit"]').click();
    await expect(page).toHaveURL(/oriel-submitted=kitchen_sink/);

    const postId = findSubmissionId('_oriel_name', marker);
    expect(postId).not.toBeNull();

    const box = await openSubmission(page, postId!);
    await expect(box.locator('h2')).toHaveText('Submission Data');

    expect(await readRows(box)).toEqual([
      { label: 'Name', field: 'name', value: marker },
      { label: 'Email', field: 'email', value: `${marker}@example.com` },
      // pre-wrap keeps the textarea's newline visible.
      { label: 'Message', field: 'message', value: 'First line\nSecond line' },
      // Checkbox stores 1, select and radio store the option key.
      { label: 'Agree', field: 'agree', value: 'Yes' },
      { label: 'Topic', field: 'topic', value: 'Support' },
      {
        label: 'Preferred contact method',
        field: 'contact_method',
        value: 'Phone',
      },
      { label: 'Source', field: 'source', value: 'fixture-default' },
    ]);

    // Nothing unrecognized: every stored key matched a field.
    await expect(box.locator('table.oriel-submission')).toHaveCount(1);
  });

  test('shows "No field data" for a blank field but "No" for an unchecked checkbox', async ({
    page,
  }) => {
    const marker = uniqueMarker('viewer-blank');

    await page.goto('/kitchen-sink/');
    const form = page.locator('form#oriel-form-kitchen_sink');
    await form.locator('#oriel_name').fill(marker);
    await form.locator('#oriel_email').fill(`${marker}@example.com`);
    // Message, agree, topic and contact_method left alone.
    await form.locator('[type="submit"]').click();
    await expect(page).toHaveURL(/oriel-submitted=kitchen_sink/);

    const postId = findSubmissionId('_oriel_name', marker);
    expect(postId).not.toBeNull();

    const box = await openSubmission(page, postId!);
    const rows = await readRows(box);
    const valueOf = (field: string) =>
      rows.find((row) => row.field === field)?.value;

    expect(valueOf('message')).toBe('No field data');
    // A stored 0 is data, not emptiness.
    expect(valueOf('agree')).toBe('No');
  });
});

test.describe('meta the definition no longer covers', () => {
  test('groups unrecognized keys below the known fields and hides control flags', async ({
    page,
  }) => {
    const marker = uniqueMarker('viewer-unrecognized');
    const postId = createSubmission({
      formId: 'kitchen_sink',
      title: marker,
      meta: {
        _oriel_name: marker,
        // An option that has since been removed from the field.
        _oriel_topic: 'retired_option',
        // A field that has since been renamed.
        _oriel_renamed_field: 'still here',
        // Control flag CleanupStep reads — never submission data.
        _oriel_do_not_delete: '1',
      },
    });

    const box = await openSubmission(page, postId);

    await expect(box.locator('table.oriel-submission')).toHaveCount(2);
    await expect(box.locator('.oriel-submission__heading')).toHaveText(
      'Unrecognized data',
    );

    const known = await readRows(box, 0);
    expect(known.find((row) => row.field === 'name')?.value).toBe(marker);
    // No matching option left, so the stored key stands in for its label.
    expect(known.find((row) => row.field === 'topic')?.value).toBe(
      'retired_option',
    );

    expect(await readRows(box, 1)).toEqual([
      { label: '_oriel_renamed_field', field: '', value: 'still here' },
    ]);

    await expect(box).not.toContainText('do_not_delete');
  });

  test('still shows every value when the form is no longer registered', async ({
    page,
  }) => {
    const marker = uniqueMarker('viewer-gone');
    const postId = createSubmission({
      formId: 'form_that_went_away',
      title: marker,
      meta: { _oriel_zebra: 'last', _oriel_alpha: 'first' },
    });

    const box = await openSubmission(page, postId);

    // One table, and it is the unrecognized group, sorted alphabetically.
    await expect(box.locator('table.oriel-submission')).toHaveCount(1);
    await expect(box.locator('.oriel-submission__heading')).toBeVisible();
    expect(await readRows(box)).toEqual([
      { label: '_oriel_alpha', field: '', value: 'first' },
      { label: '_oriel_zebra', field: '', value: 'last' },
    ]);
  });
});

test.describe('escaping', () => {
  test('renders HTML in a stored value as literal text', async ({ page }) => {
    const marker = uniqueMarker('viewer-escaping');
    const script = '<script>window.orielXss = true;</script>';
    const postId = createSubmission({
      formId: 'kitchen_sink',
      title: marker,
      meta: { _oriel_name: marker, _oriel_message: script },
    });

    const box = await openSubmission(page, postId);
    const rows = await readRows(box);

    expect(rows.find((row) => row.field === 'message')?.value).toBe(script);
    await expect(box.locator('script')).toHaveCount(0);
    expect(await page.evaluate(() => 'orielXss' in window)).toBe(false);
  });

  test('escapes what oriel_admin_display_value returns', async ({ page }) => {
    const marker = uniqueMarker('viewer-filter');
    const postId = createSubmission({
      formId: 'kitchen_sink',
      // The fixture mu-plugin rewrites this sentinel into markup.
      title: marker,
      meta: { _oriel_name: 'ORIEL_FILTER_ME', _oriel_message: marker },
    });

    const box = await openSubmission(page, postId);
    const rows = await readRows(box);

    expect(rows.find((row) => row.field === 'name')?.value).toBe(
      '<em>filtered name</em>',
    );
    await expect(box.locator('em')).toHaveCount(0);
  });
});

test.describe('a submission with nothing stored', () => {
  test('reads as one line rather than a table of empty rows', async ({
    page,
  }) => {
    const postId = createSubmission({
      formId: 'kitchen_sink',
      title: uniqueMarker('viewer-empty'),
      meta: {},
    });

    const box = await openSubmission(page, postId);

    await expect(box.locator('.oriel-submission__empty')).toHaveText(
      'No submission data',
    );
    await expect(box.locator('table.oriel-submission')).toHaveCount(0);
  });

  test('still lists its fields when the values it stored are blank', async ({
    page,
  }) => {
    // Absent meta and blank meta are different states: CreatePostStep writes ''
    // for every field left unfilled, and those rows still belong on screen.
    const postId = createSubmission({
      formId: 'kitchen_sink',
      title: uniqueMarker('viewer-blank-meta'),
      meta: { _oriel_name: '', _oriel_message: '' },
    });

    const box = await openSubmission(page, postId);

    await expect(box.locator('.oriel-submission__empty')).toHaveCount(0);
    expect((await readRows(box)).map((row) => row.value)).toEqual([
      'No field data',
      'No field data',
      'No field data',
      'No field data',
      'No field data',
      'No field data',
      'No field data',
    ]);
  });

  test('says the same on the Add New screen', async ({ page }) => {
    await login(page, createThrowawayUser('viewer', 'administrator'));
    await page.goto('/wp-admin/post-new.php?post_type=oriel_submission');

    await expect(
      page.locator('#oriel_submission_data .oriel-submission__empty'),
    ).toHaveText('No submission data');
  });
});

test.describe('the admin stylesheet', () => {
  test('loads on submission screens and nowhere else', async ({ page }) => {
    await login(page, createThrowawayUser('viewer', 'administrator'));

    await page.goto('/wp-admin/post-new.php?post_type=oriel_submission');
    await expect(page.locator('link#oriel-admin-css')).toHaveCount(1);

    await page.goto('/wp-admin/post-new.php?post_type=page');
    await expect(page.locator('link#oriel-admin-css')).toHaveCount(0);
  });
});
