## Security

Oriel uses a multi-layered security approach designed to work under full-page caching. WP nonces are only verified for logged-in users (cached pages serve stale tokens to anonymous visitors). All other checks run unconditionally.

**Built-in checks (in order):**

1. **Honeypot** — hidden field that bots auto-fill. Field name is dynamically chosen to avoid collisions with form field IDs.
2. **Rate limiting** — IP-based throttle using transients. Sliding window: the counter resets after a full window of inactivity. See [Client IP resolution](#client-ip-resolution) if the site sits behind a proxy or CDN.
3. **Timing** — rejects submissions that arrive too quickly (< 3s) or too long after render (> 24h).
4. **Nonce** — standard WP nonce verification, logged-in users only.

### The `oriel_state` cookie

When a non-AJAX submission fails, the errors and submitted values are stored in
a 5-minute transient and the visitor is redirected back to the form with
`?oriel-errors={formId}`. The transient is keyed per visitor: by user ID for
logged-in users, and for anonymous visitors by a random single-use token
carried in an `oriel_state` cookie (HttpOnly, `SameSite=Lax`, `Secure` over
HTTPS, 5-minute lifetime).

Oriel never starts a PHP session. Caching layers routinely strip `PHPSESSID`
(Varnish cookie allowlists, Kinsta, WP Engine), which would lose the state
between the POST and the redirected-to render, and an open session serializes a
visitor's concurrent requests.

**If your host or CDN filters cookies, allowlist `oriel_state`.** Without it,
anonymous visitors whose submission fails validation see the generic error
banner but an empty form — no inline errors, nothing repopulated.

Cacheability is unaffected:

- The cookie is set only on the error redirect — a POST response, never cached.
- The `?oriel-errors` render sends no-cache headers alongside the `Set-Cookie`
  that clears the token, so nothing stores a page carrying a visitor's errors.
- A plain render never touches the cookie and emits no `Set-Cookie`.

The one residue: a visitor who abandons the error page keeps the cookie until it
expires, so on hosts that bypass the cache for requests carrying unknown cookies
that visitor's own next few page views may miss cache. Nothing shared is
affected, and it clears itself within 5 minutes.

### The feedback hydration endpoint

Where the cache key excludes the query string, PHP never runs on the redirect
back and the client recovers the feedback itself from
`POST /wp-json/oriel/v1/feedback` — see
[Feedback hydration](submissions.md#feedback-hydration) and
[ADR-0009](adr/0009-client-side-feedback-hydration.md).

The route is open (`permission_callback` is `__return_true`), for the same
reason `/submit` is: authentication would break anonymous visitors, who are the
ones behind the cache. **The per-visitor state key is the capability** — the
`oriel_state` cookie token, or the user ID for logged-in visitors. Without one,
the endpoint returns empty feedback and the client renders nothing. Its response
is `no-store`, so nothing between the visitor and PHP may keep a copy of one
visitor's errors and values.

Cross-site requests reach no further than an anonymous one: the endpoint reads
state through the caller's own cookie, and a logged-in read additionally needs
the `wp_rest` nonce WordPress requires for cookie-authenticated REST — without
it core treats the request as logged out.

The one thing the endpoint hands out unconditionally is the form's configured
confirmation message, which is public text the form prints on any successful
submission.

**No-JS limit.** Behind a query-insensitive cache, a visitor without JavaScript
gets no feedback at all — the submission still completes, but the page they land
on is the cached bare form. Accepted in ADR-0009.

### Security Hooks

| Filter                               | Description                                            | Default                                                    |
| ------------------------------------ | ------------------------------------------------------ | ---------------------------------------------------------- |
| `oriel_security_checks`              | Array of `SecurityCheckInterface` instances to run     | All 4 built-in checks                                      |
| `oriel_security_honeypot_candidates` | Array of candidate honeypot field names                | 22 tempting names (`address_line_1`, `phone_number`, etc.) |
| `oriel_security_rate_limit`          | Max submissions per window                             | `5`                                                        |
| `oriel_security_rate_window`         | Rate limit window in seconds                           | `600` (10 min)                                             |
| `oriel_security_min_time`            | Minimum seconds between render and submit              | `3`                                                        |
| `oriel_security_max_time`            | Maximum seconds between render and submit              | `86400` (24h)                                              |
| `oriel_security_error_message`       | Rejection message (keep generic to avoid info leakage) | `'Submission rejected.'`                                   |
| `oriel_trusted_ip_header`            | Forwarding header to resolve the client IP from        | `null` (`ORIEL_TRUSTED_IP_HEADER` constant if defined)     |
| `oriel_trusted_ip_environment`       | Hosting environment shorthand for the above            | `null` (`ORIEL_TRUSTED_IP_ENVIRONMENT` constant if defined) |
| `oriel_client_ip`                    | Final resolved client IP                               | Resolved IP (see [Client IP resolution](#client-ip-resolution)) |
| `oriel_captcha_providers`            | Map of provider slug → class name                      | `['recaptcha' => RecaptchaProvider::class, 'turnstile' => TurnstileProvider::class]` |

#### Adding a custom security check

```php
use Oriel\Security\SecurityCheckInterface;
use Oriel\Processing\ProcessingContext;

class RecaptchaCheck implements SecurityCheckInterface
{
    public function check(ProcessingContext $context): ?string
    {
        // Verify reCAPTCHA token...
        return null; // null = pass, string = rejection message
    }
}

add_filter('oriel_security_checks', function (array $checks): array {
    $checks[] = new RecaptchaCheck();
    return $checks;
});
```

#### Adjusting rate limits

```php
add_filter('oriel_security_rate_limit', fn () => 10);     // 10 submissions
add_filter('oriel_security_rate_window', fn () => 300);    // per 5 minutes
```

### Client IP resolution

Rate limiting keys off the client IP. By default this is `REMOTE_ADDR` — the only value a client can't spoof. But behind a reverse proxy or CDN (Cloudflare, a load balancer, nginx in front of PHP-FPM), `REMOTE_ADDR` is the proxy's IP, so all visitors share one rate limit bucket.

Forwarding headers like `X-Forwarded-For` are client-controlled and can't be trusted automatically — Oriel only reads one when you declare your proxy topology. Do **not** configure a header unless the proxy actually sets it; on an unproxied site this would let clients spoof their IP.

**Environment shorthand** — for common setups, name the platform:

```php
// wp-config.php
define('ORIEL_TRUSTED_IP_ENVIRONMENT', 'cloudflare');

// …or via filter
add_filter('oriel_trusted_ip_environment', fn () => 'cloudflare');
```

Supported values: `cloudflare` (CF-Connecting-IP), `kinsta` (Cloudflare-shaped), `wpengine` (X-Forwarded-For).

**Explicit header** — for anything else, name the header your proxy sets. Takes precedence over the environment shorthand:

```php
// wp-config.php
define('ORIEL_TRUSTED_IP_HEADER', 'X-Real-IP');

// …or via filter
add_filter('oriel_trusted_ip_header', fn () => 'X-Real-IP');
```

Chain-style headers (`X-Forwarded-For`) are parsed right-to-left, taking the first public IP — trusted proxies append to the right, so client-seeded entries are ignored. Every value is validated as an IP; missing or invalid headers fall back to `REMOTE_ADDR`.

**Full control** — for multi-hop or unusual topologies, filter the resolved value directly:

```php
add_filter('oriel_client_ip', function (string $ip): string {
    // Custom resolution logic...
    return $ip;
});
```
