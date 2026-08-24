## Submission Storage

Submissions are stored as the `oriel_submission` custom post type. Field values are stored as post meta with `_oriel_` prefix.

```php
$value = oriel_get_submission_data($postId, 'email');
// equivalent to: get_post_meta($postId, '_oriel_email', true);
```

## AJAX Submissions

When `'ajax' => true` is set in form options, the form submits via `fetch()` to the REST API instead of a full page reload.

- Validation errors display inline next to their fields
- Success shows the confirmation message and resets the form
- If `redirect` is set, the browser navigates after success
- Security fields (honeypot, timing token, nonce) are included automatically via `FormData`
- The timing token is regenerated after each successful submission

When `ajax` is `false` (default), forms POST normally and redirect back with `?oriel-submitted` or `?oriel-errors` query params. The JS handles scrolling to the form on reload.

The `oriel` script is enqueued automatically whenever any form renders. It provides:

1. **Scroll-to-form** — scrolls to the form on page load when `?oriel-errors={id}` or `?oriel-submitted={id}` is present
2. **Toggle buttons** — expands/collapses forms using the `hide` shortcode option
3. **AJAX submission** — only on forms with `ajax` enabled
4. **Feedback hydration** — recovers non-AJAX feedback when a cache served the redirect target

## Feedback hydration

Non-AJAX feedback is addressed entirely by query arg, so PHP has to run on the
redirect target to render it. A cache whose key **excludes the query string**
(CloudFront's managed `CachingOptimized` policy, Cloudflare's "cache everything
+ ignore query string") answers `?oriel-errors=` / `?oriel-submitted=` with its
stored copy of the bare page instead: the submission completes normally — post
stored, email sent — but no banner, no inline errors, no repopulated values and
no confirmation appear.

The browser's address bar survives caching, so it is the fallback's trigger. On
load, the bundled JS checks whether the URL names a feedback query arg for a
form on the page whose markup shows no feedback, and if so fetches the feedback
and renders it: the error banner, per-field errors and submitted values, or the
confirmation message.

- **The server render stays primary.** Where PHP serves the redirect target it
  renders feedback exactly as before, and stamps `data-oriel-feedback` on the
  `<form>`; the client sees that and does nothing.
- **Error state is still read once.** Whichever of the two reads it first wins;
  the other finds nothing and renders nothing.
- **No-JS visitors behind such a cache still lose their feedback.** An accepted
  limit — see [ADR-0009](adr/0009-client-side-feedback-hydration.md).

## REST API

AJAX submissions post to: `POST /wp-json/oriel/v1/submit`

Body: `{ oriel_form_id, oriel: { field_id: value } }`

Nonce (`_oriel_nonce`) is only required for logged-in users. See [Security](security.md#security).

Feedback hydration fetches from: `POST /wp-json/oriel/v1/feedback`

Body: `{ oriel_form_id }`. Responds with `{ success, errors, values, message }` —
the consumed error state plus the form's confirmation, so one call serves both
flows. POST-only and sent with no-cache headers, because the response carries
one visitor's own submission back to them. Logged-in requests need the standard
`wp_rest` nonce (`_wpnonce`), which the form already renders, or WordPress
demotes the request to a logged-out one and cannot find the user's state.
