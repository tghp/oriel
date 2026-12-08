## Submission Storage

Submissions are stored as the `oriel_submission` custom post type. Field values are stored as post meta with `_oriel_` prefix.

```php
$value = oriel_get_submission_data($postId, 'email');
// equivalent to: get_post_meta($postId, '_oriel_email', true);
```

## Submission Viewer

The edit screen for a submission shows a read-only **Submission Data** box. It resolves the form definition from the post's `oriel_form` term, so each row pairs a stored value with its field's label and field ID, in definition order.

- Values are rendered by their field type's [`displayValue()`](fields.md#display-values) — a checkbox reads "Yes"/"No", a select or radio shows the option's label — and filtered through `oriel_admin_display_value`.
- A field with nothing stored shows "No field data". An unchecked checkbox stores `0`, which is a value, so it shows "No".
- Meta whose key matches no field in the form's current definition — a renamed or removed field, or a form no longer registered — appears in a separate **Unrecognized data** group below, keyed by raw meta key. Nothing stored is ever hidden.
- `_oriel_do_not_delete` is a control flag rather than submission data, and never appears.

The viewer never writes: form behavior comes from the code that defines the form ([ADR-0001](adr/0001-code-defined-forms-no-admin-ui.md)).

## AJAX Submissions

When `'ajax' => true` is set in form options, the form submits via `fetch()` to the REST API instead of a full page reload.

- Validation errors display inline next to their fields
- Success shows the confirmation message and resets the form
- If `redirect` is set, the browser navigates after success
- Every success dispatches an `oriel:success` DOM event on the form, bubbling, with `detail.formId` (before navigating, on the redirect path). See [JavaScript events](hooks.md#javascript-events)
- Security fields (honeypot, timing token, nonce) are included automatically via `FormData`
- The timing token is regenerated after each successful submission

When `ajax` is `false` (default), forms POST normally and redirect back with `?oriel-submitted` or `?oriel-errors` query params. The JS handles scrolling to the form on reload.

The `oriel` script is enqueued automatically whenever any form renders. It provides:

1. **Scroll-to-form** — scrolls to the form on page load when `?oriel-errors={id}` or `?oriel-submitted={id}` is present
2. **Toggle buttons** — expands/collapses forms using the `hide` shortcode option
3. **AJAX submission** — only on forms with `ajax` enabled

## REST API

AJAX submissions post to: `POST /wp-json/oriel/v1/submit`

Body: `{ oriel_form_id, oriel: { field_id: value } }`

Nonce (`_oriel_nonce`) is only required for logged-in users. See [Security](security.md#security).
