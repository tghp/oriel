import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { normalizeFormHtml } from '../support/html';
import { expectScrolledToForm, giveScrollHeadroom } from '../support/scroll';
import { uniqueMarker } from '../support/markers';
import { waitForMessage } from '../support/mailpit';
import { findSubmissionMeta } from '../support/wp';

/**
 * tghpmb compat mode contract: with `compat => 'tghpmb'`, Oriel's rendered
 * HTML must keep matching the selectors that existing Meta-Box-era
 * stylesheets target. Every transformation asserted below comes from
 * src/Compat/TghpmbCompat.php; the fixture form is `compat_tghpmb`
 * (compat_prefix `_tghptest_`, form class `contact-block`, fields: email
 * `email` + text `message` — the latter classed `message-field` — both
 * required).
 *
 * Compat *appends* its Meta Box tokens to Oriel's own rather than replacing
 * them (ADR-0008), so every class assertion below is a superset: Oriel's
 * tokens first, then any developer-supplied class, then the compat tokens.
 * The exact-value assertions are deliberate — they are the contract
 * documentation for compat mode, so they get updated, never loosened.
 */

const FORM_ID = 'compat_tghpmb';
const PAGE_PATH = '/compat-tghpmb/';
const COMPAT_PREFIX = '_tghptest_';

// The AJAX twin of the fixture form, for the client-rendered banner and
// field-error cases. Same compat config, no developer-supplied classes.
const AJAX_FORM_ID = 'compat_tghpmb_ajax';
const AJAX_PAGE_PATH = '/compat-tghpmb-ajax/';

// The multi-control twin: a required radio group and a required checkbox, both
// hand-written outside the shared attribute builder. Non-AJAX.
const CHOICES_FORM_ID = 'compat_tghpmb_choices';
const CHOICES_PAGE_PATH = '/compat-tghpmb-choices/';

/**
 * Error-state tokens, per element. Compat appends `rwmb-error` to the control
 * and the error element — the two elements jQuery-validation marked — and adds
 * nothing to the field wrapper, which Meta Box left alone.
 */
const FIELD_ERROR_CLASS = 'oriel-field--has-error';
const CONTROL_ERROR_CLASS = 'oriel-field__control--has-error rwmb-error';
const ERROR_EL_CLASS = 'oriel-field__error rwmb-error';

const ERROR_BANNER_CLASS =
  'oriel-form__message oriel-form__message--error notice notice-error is-dismissible';
const SUCCESS_BANNER_CLASS =
  'oriel-form__message oriel-form__message--success rwmb-confirmation';

// Identical on both surfaces — PHP renders this literal, oriel.js builds it.
const ERROR_TEXT =
  'There were errors with your submission. Please correct them and try again.';

const COMPAT_CSS_PATH = path.resolve(
  __dirname,
  '../../assets/compat/tghpmb.css',
);

/**
 * Class tokens in assets/compat/tghpmb.css that intentionally do NOT match
 * the steady-state rendered form. This skip-list is part of the contract
 * documentation: anything listed here is state-dependent, JS-added, admin
 * screen chrome, or a field type the fixture form doesn't include. Every
 * other class token in the stylesheet must match at least one element on
 * the rendered page.
 */
const SELECTOR_SKIP_LIST: Record<string, string> = {
  // ── Meta Box clone/sortable feature — Oriel has no cloneable fields, so
  //    this structure can never appear in Oriel output.
  'rwmb-clone': 'Meta Box cloneable-field markup; Oriel does not render clones',
  'rwmb-clone-icon': 'drag handle inside Meta Box clone rows',
  'rwmb-clone-template': 'hidden clone template row, Meta Box JS feature',
  'rwmb-sort-clone': 'sortable clone row, Meta Box JS feature',
  'remove-clone': 'JS-added clone control button',
  'add-clone': 'JS-added clone control button',
  dashicons: 'icon font class used only inside clone controls',
  'rwmb-sortable-placeholder': 'jQuery UI drag state, added while sorting',

  // ── Validation state — only on a field that failed, so never on a
  //    steady-state render. Asserted by the inline field error tests below,
  //    on both the server-rendered and the AJAX surface.
  'rwmb-error': 'error state token; see the "inline field errors" tests',

  // ── Field types / markup the compat fixture form does not include.
  //    Compat emits rwmb-{type} per configured field, so these would apply
  //    to forms with the matching field types.
  'rwmb-textarea': 'textarea field type not in the compat_tghpmb fixture',
  'rwmb-hidden-wrapper': 'hidden field type not in the compat_tghpmb fixture',
  'rwmb-input-group': 'Meta Box input-group markup, no Oriel equivalent',
  'select2-container': 'select2 JS enhancement of select fields',

  // ── wp-admin-only selectors carried over from the Meta Box stylesheet;
  //    they target edit screens, never frontend form output.
  'edit-post-meta-boxes-area': 'block editor meta box area (admin)',
  'is-side': 'block editor side panel state (admin)',
  inside: 'postbox body (admin)',
  'rwmb-meta-box': 'admin meta box container',
  postbox: 'admin meta box container',
  hndle: 'admin postbox heading',
  handlediv: 'admin postbox toggle',
  'postbox-header': 'admin postbox header',
  postarea: 'admin post editor area',
  'rwmb-seamless': 'admin seamless meta box style',
};

/**
 * Extract unique class tokens from the selector portions of a stylesheet.
 * Walks braces so declaration bodies (e.g. url(...) values) are excluded,
 * and selectors inside @media blocks are still collected.
 */
function extractClassTokens(css: string): string[] {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const selectors: string[] = [];
  let buf = '';

  for (const ch of stripped) {
    if (ch === '{') {
      selectors.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      buf = '';
    } else {
      buf += ch;
    }
  }

  const tokens = new Set<string>();

  for (const selector of selectors) {
    if (selector.startsWith('@')) {
      continue;
    }

    for (const match of selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
      tokens.add(match[1]);
    }
  }

  return [...tokens];
}

test.describe('tghpmb compat mode', () => {
  test('rewrites markup to the Meta Box selector contract', async ({
    page,
  }) => {
    await page.goto(PAGE_PATH);

    // Outer wrapper: Oriel's classes, the form's `class` option, then the
    // tghpform tokens. The wrapper id goes (filterWrapperId returns '') —
    // an id can't be appended to, so oriel.js uses the marker attribute.
    const wrapper = page.locator('div.tghpform');
    await expect(wrapper).toHaveCount(1);
    await expect(wrapper).toHaveAttribute(
      'class',
      `oriel-form oriel-form--${FORM_ID} contact-block tghpform tghpform--${FORM_ID}`,
    );
    expect(await wrapper.getAttribute('id')).toBeNull();
    await expect(wrapper).toHaveAttribute('data-oriel-form-wrapper', FORM_ID);

    // Form element: id becomes the bare form ID, Meta Box's classes append.
    const form = wrapper.locator(`form#${FORM_ID}`);
    await expect(form).toHaveCount(1);
    await expect(form).toHaveAttribute(
      'class',
      'oriel-form__form rwmb-form mbfs-form',
    );
    await expect(form).toHaveAttribute('method', 'post');

    // The has-value classes oriel.js applies carry both namings; it splits
    // these attributes on whitespace.
    await expect(form).toHaveAttribute(
      'data-oriel-has-value-input',
      'oriel-has-value has-value',
    );
    await expect(form).toHaveAttribute(
      'data-oriel-has-value-field',
      'oriel-field--has-value has-value',
    );

    // Fields wrapper: rwmb classes plus the form_{id} id attribute.
    const fieldsWrapper = form.locator(`div#form_${FORM_ID}`);
    await expect(fieldsWrapper).toHaveAttribute(
      'class',
      'oriel-form__fields rwmb-form-fields form',
    );

    // Per-field wrappers: rwmb-field + type-specific rwmb-{type}-wrapper +
    // field-{id} + required (both fixture fields are required). The message
    // field's `class` sits between Oriel's tokens and the compat ones.
    const emailField = fieldsWrapper.locator('.field-email');
    await expect(emailField).toHaveAttribute(
      'class',
      'oriel-field oriel-field--email oriel-field--oriel_email'
        + ' rwmb-field rwmb-email-wrapper field-email required',
    );

    const messageField = fieldsWrapper.locator('.field-message');
    await expect(messageField).toHaveAttribute(
      'class',
      'oriel-field oriel-field--text oriel-field--oriel_message message-field'
        + ' rwmb-field rwmb-text-wrapper field-message required',
    );

    const perField = [
      { field: emailField, fieldId: 'email', type: 'email' },
      { field: messageField, fieldId: 'message', type: 'text' },
    ] as const;

    for (const { field, fieldId, type } of perField) {
      // Label wrapper carries the compat-prefixed id that aria-labelledby
      // points at.
      const labelWrapper = field.locator('div.rwmb-label');
      await expect(labelWrapper).toHaveAttribute(
        'class',
        'oriel-field__label-wrapper rwmb-label',
      );
      await expect(labelWrapper).toHaveAttribute(
        'id',
        `${COMPAT_PREFIX}${fieldId}-label`,
      );

      // Meta Box's label carried no class of its own, so there is nothing to
      // append and Oriel's own rides through unchanged.
      const label = labelWrapper.locator('label');
      await expect(label).toHaveAttribute('class', 'oriel-field__label');
      await expect(label).toHaveAttribute('for', `oriel_${fieldId}`);

      // Required marker gains rwmb-required.
      const required = label.locator('span.rwmb-required');
      await expect(required).toHaveText('*');
      await expect(required).toHaveAttribute(
        'class',
        'oriel-field__required rwmb-required',
      );

      // Input wrapper gains rwmb-input; the control gets the type class after
      // Oriel's own control class, plus the compat-prefixed aria-labelledby.
      const inputWrapper = field.locator('div.rwmb-input');
      await expect(inputWrapper).toHaveAttribute(
        'class',
        'oriel-field__input rwmb-input',
      );

      const input = inputWrapper.locator(`input[name="oriel[${fieldId}]"]`);
      await expect(input).toHaveAttribute(
        'class',
        `oriel-field__control rwmb-${type}`,
      );
      await expect(input).toHaveAttribute('type', type);
      await expect(input).toHaveAttribute(
        'aria-labelledby',
        `${COMPAT_PREFIX}${fieldId}-label`,
      );

      // The error element is a <p>, the control's next sibling inside the
      // input wrapper (where jQuery-validation injected its own), carrying the
      // compat-prefixed id aria-describedby points at. Empty on a clean
      // render, and with no error-state token on it.
      const errorEl = inputWrapper.locator('> p.oriel-field__error');
      await expect(errorEl).toHaveAttribute('class', 'oriel-field__error');
      await expect(errorEl).toHaveAttribute(
        'id',
        `${COMPAT_PREFIX}${fieldId}-error`,
      );
      await expect(errorEl).toHaveAttribute('data-error-for', `oriel_${fieldId}`);
      await expect(errorEl).toHaveText('');
      await expect(input).toHaveAttribute(
        'aria-describedby',
        `${COMPAT_PREFIX}${fieldId}-error`,
      );
    }

    // Submit structure: rwmb wrapper > rwmb-input > button carrying the
    // configured submit_class plus Meta Box's rwmb_submit name/value pair.
    const submitWrapper = form.locator('div.rwmb-form-submit');
    await expect(submitWrapper).toHaveAttribute(
      'class',
      'oriel-form__submit rwmb-field rwmb-button-wrapper rwmb-form-submit',
    );

    const submitInner = submitWrapper.locator('div.rwmb-input');
    await expect(submitInner).toHaveAttribute(
      'class',
      'oriel-form__submit-input rwmb-input',
    );

    const submitButton = submitInner.locator('button[type="submit"]');
    await expect(submitButton).toHaveAttribute(
      'class',
      'rwmb-button button button--blue-dark',
    );
    await expect(submitButton).toHaveAttribute('name', 'rwmb_submit');
    await expect(submitButton).toHaveAttribute('value', '1');
  });

  test('leaves Oriel plumbing untouched', async ({ page }) => {
    await page.goto(PAGE_PATH);

    const form = page.locator(`form#${FORM_ID}`);

    // Input name format is still oriel[...] — compat only changes classes
    // and presentation attributes, not what gets POSTed.
    await expect(form.locator('input[name="oriel[email]"]')).toBeVisible();
    await expect(form.locator('input[name="oriel[message]"]')).toBeVisible();
    await expect(form.locator('input[name="oriel_form_id"]')).toHaveValue(
      FORM_ID,
    );

    // Security fields still render: timing token, plus the honeypot —
    // 'comment' is the first HoneypotCheck candidate that doesn't collide
    // with a fixture field ID.
    await expect(form.locator('input[name="_oriel_tk"]')).toBeAttached();

    const honeypot = form.locator('input[name="comment"]');
    await expect(honeypot).toBeAttached();
    await expect(honeypot).toHaveAttribute('tabindex', '-1');

    // Error elements keep their Oriel class and data-error-for hook, whatever
    // the compat mode has done to their id.
    await expect(
      form.locator('p.oriel-field__error[data-error-for="oriel_email"]'),
    ).toBeAttached();
    await expect(
      form.locator('p.oriel-field__error[data-error-for="oriel_message"]'),
    ).toBeAttached();
  });

  test('normalized form HTML matches snapshot', async ({ page }) => {
    await page.goto(PAGE_PATH);

    const html = await page
      .locator('div.tghpform')
      .evaluate((el) => el.outerHTML);

    expect(normalizeFormHtml(html)).toMatchSnapshot(
      'compat-tghpmb-form.html',
    );
  });

  test('every steady-state stylesheet selector matches the rendered form', async ({
    page,
  }) => {
    await page.goto(PAGE_PATH);

    // The compat stylesheet is enqueued at render time.
    await expect(page.locator('link#oriel-compat-tghpmb-css')).toBeAttached();

    const css = fs.readFileSync(COMPAT_CSS_PATH, 'utf8');
    const tokens = extractClassTokens(css);

    // Parsing sanity check — if extraction breaks, fail loudly instead of
    // vacuously passing on an empty token list.
    expect(tokens).toContain('rwmb-field');

    // Skip-list hygiene: every entry must still exist in the stylesheet,
    // otherwise the skip-list has gone stale.
    for (const skipped of Object.keys(SELECTOR_SKIP_LIST)) {
      expect(tokens, `stale skip-list entry: ${skipped}`).toContain(skipped);
    }

    const steadyState = tokens.filter((t) => !(t in SELECTOR_SKIP_LIST));
    expect(steadyState.length).toBeGreaterThan(0);

    for (const cls of steadyState) {
      const count = await page.locator(`.${cls}`).count();
      expect(
        count,
        `stylesheet class .${cls} matches nothing on the rendered page`,
      ).toBeGreaterThan(0);
    }
  });

  test('compat form still submits end to end', async ({ page }) => {
    const marker = uniqueMarker('compat-tghpmb');
    const email = `${marker}@example.test`;

    await page.goto(PAGE_PATH);
    await page.fill('input[name="oriel[email]"]', email);
    await page.fill('input[name="oriel[message]"]', marker);
    await page.click(`form#${FORM_ID} button[type="submit"]`);

    // Non-AJAX flow: redirect back with the submitted flag + confirmation.
    await expect(page).toHaveURL(/oriel-submitted=compat_tghpmb/);
    await expect(page.locator('.oriel-form__message--success')).toContainText(
      'Thanks — your compat_tghpmb submission was received.',
    );

    // Submission stored with meta intact.
    const meta = findSubmissionMeta('_oriel_message', marker);
    expect(meta).not.toBeNull();
    expect(meta?.['_oriel_email']).toBe(email);
  });

  /**
   * Per-field inline errors (issue #15). Three elements get marked — the field
   * wrapper, the control, the error element — and both surfaces must produce
   * the same tokens in the same order, since a stylesheet cannot tell whether
   * PHP rendered the failure or oriel.js applied it.
   *
   * The email field is the cross-surface comparison: its markup is identical
   * on the non-AJAX and AJAX fixture forms.
   */
  test.describe('inline field errors', () => {
    async function expectEmailFieldInError(page: Page, formId: string) {
      const field = page.locator(`form#${formId} .field-email`);

      await expect(field).toHaveAttribute(
        'class',
        'oriel-field oriel-field--email oriel-field--oriel_email'
          + ' rwmb-field rwmb-email-wrapper field-email required'
          + ` ${FIELD_ERROR_CLASS}`,
      );

      const control = field.locator('input[name="oriel[email]"]');
      await expect(control).toHaveAttribute(
        'class',
        `oriel-field__control rwmb-email ${CONTROL_ERROR_CLASS}`,
      );

      const errorEl = field.locator('p[data-error-for="oriel_email"]');
      await expect(errorEl).toHaveAttribute('class', ERROR_EL_CLASS);
      await expect(errorEl).toHaveAttribute(
        'id',
        `${COMPAT_PREFIX}email-error`,
      );
      await expect(errorEl).toHaveText('Email is required.');
    }

    test('a failed non-AJAX submit marks the wrapper, control and error element', async ({
      page,
    }) => {
      await page.goto(PAGE_PATH);
      // Both fields are required; an empty submit forces validation errors.
      await page.click(`form#${FORM_ID} button[type="submit"]`);
      await expect(page).toHaveURL(new RegExp(`oriel-errors=${FORM_ID}`));

      await expectEmailFieldInError(page, FORM_ID);
    });

    test('a failed AJAX submit marks them identically', async ({ page }) => {
      await page.goto(AJAX_PAGE_PATH);
      await page.click(`form#${AJAX_FORM_ID} button[type="submit"]`);

      // oriel.js finds the wrapper by .oriel-field--{inputId} and the controls
      // within it; appending is what keeps those hooks alive under compat.
      await expectEmailFieldInError(page, AJAX_FORM_ID);
    });

    test('a following AJAX success leaves no error token behind', async ({
      page,
    }) => {
      const marker = uniqueMarker('compat-ajax-error-clear');
      const submit = `form#${AJAX_FORM_ID} button[type="submit"]`;

      await page.goto(AJAX_PAGE_PATH);
      await page.click(submit);
      await expectEmailFieldInError(page, AJAX_FORM_ID);

      await page.fill('input[name="oriel[email]"]', `${marker}@example.test`);
      await page.fill('input[name="oriel[message]"]', marker);
      await page.click(submit);

      await expect(page.locator('.oriel-form__message--success')).toBeVisible();

      // Every token of the multi-token compat values comes off again.
      const field = page.locator(`form#${AJAX_FORM_ID} .field-email`);
      await expect(field).not.toHaveClass(/oriel-field--has-error/);

      const control = field.locator('input[name="oriel[email]"]');
      await expect(control).not.toHaveClass(/oriel-field__control--has-error/);
      await expect(control).not.toHaveClass(/rwmb-error/);

      const errorEl = field.locator('p[data-error-for="oriel_email"]');
      await expect(errorEl).toHaveAttribute('class', 'oriel-field__error');
      await expect(errorEl).toHaveText('');
    });

    test('every control in a radio group and a checkbox gets marked', async ({
      page,
    }) => {
      await page.goto(CHOICES_PAGE_PATH);
      await page.click(`form#${CHOICES_FORM_ID} button[type="submit"]`);
      await expect(page).toHaveURL(
        new RegExp(`oriel-errors=${CHOICES_FORM_ID}`),
      );

      const form = page.locator(`form#${CHOICES_FORM_ID}`);

      // Radio group: the wrapper marked once, every radio in it marked
      // individually — jQuery-validation did the same to a group.
      const radioField = form.locator('.field-contact_method');
      await expect(radioField).toHaveAttribute(
        'class',
        'oriel-field oriel-field--radio oriel-field--oriel_contact_method'
          + ' rwmb-field rwmb-radio-wrapper field-contact_method required'
          + ` ${FIELD_ERROR_CLASS}`,
      );

      const radios = radioField.locator('input[type="radio"]');
      await expect(radios).toHaveCount(2);

      for (const optionId of ['email', 'phone']) {
        const radio = radioField.locator(`input#oriel_contact_method_${optionId}`);
        await expect(radio).toHaveAttribute(
          'class',
          `oriel-field__control rwmb-radio ${CONTROL_ERROR_CLASS}`,
        );
        await expect(radio).toHaveAttribute(
          'aria-describedby',
          `${COMPAT_PREFIX}contact_method-error`,
        );
      }

      const radioError = radioField.locator(
        'p[data-error-for="oriel_contact_method"]',
      );
      await expect(radioError).toHaveAttribute('class', ERROR_EL_CLASS);
      await expect(radioError).toHaveText(
        'Preferred contact method is required.',
      );

      // Checkbox: the box itself is the control; the hidden value="0"
      // companion that makes an unchecked box POST something is not, and
      // carries no class at all.
      const checkboxField = form.locator('.field-agree');
      await expect(checkboxField).toHaveAttribute(
        'class',
        'oriel-field oriel-field--checkbox oriel-field--agree'
          + ' rwmb-field rwmb-checkbox-wrapper field-agree required'
          + ` ${FIELD_ERROR_CLASS}`,
      );

      const checkbox = checkboxField.locator('input#oriel_agree');
      await expect(checkbox).toHaveAttribute(
        'class',
        `oriel-field__control rwmb-checkbox ${CONTROL_ERROR_CLASS}`,
      );
      await expect(checkbox).toHaveAttribute(
        'aria-describedby',
        `${COMPAT_PREFIX}agree-error`,
      );
      expect(
        await checkboxField
          .locator('input[type="hidden"]')
          .getAttribute('class'),
      ).toBeNull();

      const checkboxError = checkboxField.locator(
        'p[data-error-for="oriel_agree"]',
      );
      await expect(checkboxError).toHaveAttribute('class', ERROR_EL_CLASS);
      await expect(checkboxError).toHaveText('Agree is required.');
    });
  });

  test('a failed non-AJAX submit scrolls back to the form', async ({
    page,
  }) => {
    await giveScrollHeadroom(page);

    await page.goto(PAGE_PATH);
    await page.click(`form#${FORM_ID} button[type="submit"]`);
    await expect(page).toHaveURL(new RegExp(`oriel-errors=${FORM_ID}`));

    await expectScrolledToForm(page);
  });

  /**
   * The form-level banner (issue #13). Four cases: server-rendered and
   * client-rendered (AJAX), each for success and error. All four must produce
   * the same DOM — same class list, same id, same <p> wrapper — because a
   * stylesheet cannot tell which surface built the banner.
   */
  test.describe('message banner', () => {
    test('server-rendered error banner carries the Meta Box id and classes', async ({
      page,
    }) => {
      await page.goto(PAGE_PATH);
      // Both fields are required; an empty submit forces validation errors.
      await page.click(`form#${FORM_ID} button[type="submit"]`);
      await expect(page).toHaveURL(new RegExp(`oriel-errors=${FORM_ID}`));

      const banner = page.locator('#rwmb-validation-message');
      await expect(banner).toHaveCount(1);
      await expect(banner).toHaveAttribute('class', ERROR_BANNER_CLASS);
      // Text sits in a <p>, as mb-frontend-submission's did.
      await expect(banner.locator('> p')).toHaveText(ERROR_TEXT);
    });

    test('server-rendered success banner appends rwmb-confirmation and takes no id', async ({
      page,
    }) => {
      const marker = uniqueMarker('compat-banner-success');

      await page.goto(PAGE_PATH);
      await page.fill('input[name="oriel[email]"]', `${marker}@example.test`);
      await page.fill('input[name="oriel[message]"]', marker);
      await page.click(`form#${FORM_ID} button[type="submit"]`);
      await expect(page).toHaveURL(new RegExp(`oriel-submitted=${FORM_ID}`));

      const banner = page.locator('.oriel-form__message--success');
      await expect(banner).toHaveAttribute('class', SUCCESS_BANNER_CLASS);
      expect(await banner.getAttribute('id')).toBeNull();
      await expect(banner.locator('> p')).toHaveText(
        `Thanks — your ${FORM_ID} submission was received.`,
      );
    });

    test('client-rendered error banner matches the server-rendered one', async ({
      page,
    }) => {
      await page.goto(AJAX_PAGE_PATH);
      await page.click(`form#${AJAX_FORM_ID} button[type="submit"]`);

      const banner = page.locator('#rwmb-validation-message');
      await expect(banner).toHaveCount(1);
      await expect(banner).toHaveAttribute('class', ERROR_BANNER_CLASS);
      await expect(banner.locator('> p')).toHaveText(ERROR_TEXT);
    });

    test('client-rendered success banner matches the server-rendered one', async ({
      page,
    }) => {
      const marker = uniqueMarker('compat-ajax-banner');

      await page.goto(AJAX_PAGE_PATH);
      await page.fill('input[name="oriel[email]"]', `${marker}@example.test`);
      await page.fill('input[name="oriel[message]"]', marker);
      await page.click(`form#${AJAX_FORM_ID} button[type="submit"]`);

      const banner = page.locator('.oriel-form__message--success');
      await expect(banner).toHaveAttribute('class', SUCCESS_BANNER_CLASS);
      expect(await banner.getAttribute('id')).toBeNull();
      await expect(banner.locator('> p')).toHaveText(
        `Thanks — your ${AJAX_FORM_ID} submission was received.`,
      );
    });

    test('repeat AJAX submissions leave exactly one banner', async ({
      page,
    }) => {
      const marker = uniqueMarker('compat-ajax-repeat');
      const submit = `form#${AJAX_FORM_ID} button[type="submit"]`;
      const banners = page.locator('.oriel-form__message');

      await page.goto(AJAX_PAGE_PATH);

      // Two failed submits in a row: the clear-existing step must still find
      // the previous banner by Oriel's class despite the appended tokens.
      await page.click(submit);
      await expect(banners).toHaveCount(1);
      await page.click(submit);
      await expect(banners).toHaveCount(1);

      // And a success replaces the error rather than joining it.
      await page.fill('input[name="oriel[email]"]', `${marker}@example.test`);
      await page.fill('input[name="oriel[message]"]', marker);
      await page.click(submit);

      await expect(banners).toHaveCount(1);
      await expect(banners).toHaveAttribute('class', SUCCESS_BANNER_CLASS);
    });
  });

  test('notification email reaches the compat recipient', async ({ page }) => {
    const marker = uniqueMarker('compat-tghpmb-mail');
    const email = `${marker}@example.test`;

    await page.goto(PAGE_PATH);
    await page.fill('input[name="oriel[email]"]', email);
    await page.fill('input[name="oriel[message]"]', marker);
    await page.click(`form#${FORM_ID} button[type="submit"]`);
    await expect(page).toHaveURL(/oriel-submitted=compat_tghpmb/);

    const message = await waitForMessage(marker);
    expect(message.To[0].Address).toBe('compat_tghpmb@example.test');
  });
});
