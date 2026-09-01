## Field Types

Built-in: `text`, `email`, `textarea`, `checkbox`, `select`, `radio`, `hidden`, `captcha`

### Field Configuration

| Key           | Description                                           |
| ------------- | ----------------------------------------------------- |
| `id`          | Field identifier (used in meta storage and form data) |
| `name`        | Label text                                            |
| `type`        | Field type string                                     |
| `required`    | Boolean, adds validation and required attribute       |
| `std`         | Default value (string or callable)                    |
| `placeholder` | Placeholder text                                      |
| `desc`        | Description text below field (or inline for checkbox) |
| `email`       | Boolean, include field in email notifications         |
| `class`       | Extra CSS class on field wrapper                      |
| `attributes`  | Array of extra HTML attributes on the input           |
| `options`     | Key/value pairs for select and radio fields           |

### Display Values

A stored value is not a display value: a checkbox stores `1`/`0`, and select and radio store the option key while the label lives in `options`. Each field type reads its own values back through `displayValue(array $field, $value): string`, which the [submission viewer](submissions.md#submission-viewer) uses:

| Type                     | Stored    | Displayed                                    |
| ------------------------ | --------- | -------------------------------------------- |
| `checkbox`               | `1` / `0` | `Yes` / `No`                                 |
| `select`, `radio`        | Option key | The option's label (the key, if it's gone)   |
| Everything else          | As stored | As stored                                    |

**`displayValue()` must return plain text, never markup.** The viewer escapes it, and it is the only place that does — a type returning HTML would be stored XSS in wp-admin. Newlines survive via `white-space: pre-wrap` in CSS, so a textarea needs no `<br>`. See [ADR-0010](adr/0010-field-types-own-display-values.md).

### Custom Field Types

```php
add_filter('oriel_field_types', function (array $types): array {
    $types['phone'] = MyPhoneField::class; // must implement Oriel\Field\FieldInterface
    return $types;
});
```

Extending `Oriel\Field\AbstractField` is the easy path — it implements everything but `getType()` and `renderInput()`, including a `displayValue()` that returns the stored value as-is. Override `displayValue()` when the type stores something a human can't read.

### Captcha

The `captcha` field type adds reCAPTCHA or Cloudflare Turnstile verification. The widget renders where the field is placed in the field list, and verification runs server-side as a dedicated pipeline step between security checks and validation.

```php
'fields' => [
    ['id' => 'name',    'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
    ['id' => 'email',   'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
    ['id' => 'message', 'name' => 'Message', 'type' => 'textarea', 'email' => true],
    [
        'id'       => 'captcha',
        'type'     => 'captcha',
        'provider' => 'turnstile',  // 'turnstile' or 'recaptcha'
        'sitekey'  => env('TURNSTILE_SITEKEY'),
        'secret'   => env('TURNSTILE_SECRET'),
    ],
],
```

| Key        | Description                                                                            |
| ---------- | -------------------------------------------------------------------------------------- |
| `id`       | Field identifier (user-chosen, used for error display targeting)                       |
| `type`     | Must be `'captcha'`                                                                    |
| `provider` | `'turnstile'` (Cloudflare), `'recaptcha'` (Google v2) or `'recaptcha_v3'` (Google v3) |
| `sitekey`  | Public site key (rendered client-side)                                                 |
| `secret`   | Secret key (used server-side only for verification)                                    |
| `name`     | Optional label text (defaults to screen-reader-only "Verification")                    |

reCAPTCHA v3 fields take three more optional keys:

| Key         | Description                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `threshold` | Minimum score (0.0–1.0) for verification to pass. Default `0.5`.                                    |
| `action`    | The [action name](https://developers.google.com/recaptcha/docs/v3#actions) declared when minting the token and matched during verification. Default `'submit'`. |
| `badge`     | `false` hides Google's floating badge (CSS is added automatically) and renders Google's required disclosure text where the widget would sit. Default `true`. |

**How it works:**

- The field's `render()` outputs a target div with data attributes and a hidden input (`oriel[_captcha_token]`), and enqueues the provider's SDK script
- The JS explicitly renders the widget via the provider API, writing the token into the hidden input on completion. reCAPTCHA v3 has no widget: its token is minted at submit time via `grecaptcha.execute()` (v3 tokens expire after ~2 minutes, so minting on render would go stale) on both the AJAX and native submit paths
- On form submission, `CaptchaStep` reads the token and verifies it against the provider's server-side API. For v3 that means Google reports success **and** the score clears the field's `threshold` **and** the returned action matches the field's `action`
- On failure, a field-level error ("Verification failed. Please try again.") displays inline near the widget
- After a successful AJAX submission, the widget resets via the provider's `reset()` API
- The captcha field is transient — it is not stored as post meta, not included in emails, and not run through field validation

Only one captcha field per form is supported. Additional captcha fields trigger a `_doing_it_wrong()` notice and are ignored.

#### Custom captcha providers

Register additional providers via the `oriel_captcha_providers` filter. Each provider must implement `Oriel\Captcha\CaptchaProviderInterface`:

```php
use Oriel\Captcha\CaptchaProviderInterface;

class HCaptchaProvider implements CaptchaProviderInterface
{
    public function verify(string $token, string $secret, array $config = []): bool
    {
        $response = wp_remote_post('https://api.hcaptcha.com/siteverify', [
            'body' => ['secret' => $secret, 'response' => $token],
        ]);

        if (is_wp_error($response)) {
            return false;
        }

        $body = json_decode(wp_remote_retrieve_body($response), true);

        return !empty($body['success']);
    }
}

add_filter('oriel_captcha_providers', function (array $providers): array {
    $providers['hcaptcha'] = HCaptchaProvider::class;
    return $providers;
});
```

`$config` is the captcha field's configuration array, for providers with per-form verification options (the built-in v3 provider reads `threshold` and `action` from it).

The JS side also needs a matching entry in the `captchaProviders` map in `oriel.js`: widget-based providers implement `render`/`reset`, submit-time providers (like v3) implement `execute` instead.
