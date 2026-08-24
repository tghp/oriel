<?php

namespace Oriel;

/**
 * The errors and submitted values a failed non-AJAX submission leaves behind
 * for exactly one redirect back to the form.
 *
 * State lives in a short-lived transient keyed per visitor: logged-in visitors
 * by user ID, anonymous visitors by a random single-use token carried in the
 * oriel_state cookie. Deliberately no PHP session — caching layers routinely
 * strip PHPSESSID between the POST and the redirected-to render (the same
 * environment class that shaped ADR-0006), and an open session serializes
 * concurrent requests from the same visitor.
 *
 * The cookie has one stable, documented name so hosts can allowlist it; see
 * docs/security.md.
 *
 * One instance per request, held by Plugin: state is read once, and everything
 * that reads it afterwards shares that read.
 */
class ErrorState
{
    /**
     * Cookie carrying an anonymous visitor's state token. Set only on the
     * error redirect, cleared as soon as the state is read.
     */
    public const COOKIE_NAME = 'oriel_state';

    /** How long the state survives — one redirect's worth, in seconds. */
    public const TTL = 300;

    private const KEY_PREFIX = 'oriel_state_';

    /**
     * @var array<string, array|null> What has already been read, keyed by form
     *                                ID. State is consumed on first read;
     *                                later readers reuse it.
     */
    private $readState = [];

    /**
     * Store error state for one redirect back to the form.
     *
     * Must run before headers are sent — RedirectStep calls this immediately
     * before wp_redirect(). If the cookie can't be set, the anonymous visitor
     * gets the no-state fallback: generic error banner, empty form.
     */
    public function store(string $formId, array $state): void
    {
        if (is_user_logged_in()) {
            set_transient($this->userKey($formId), $state, self::TTL);

            return;
        }

        $token = bin2hex(random_bytes(16));

        set_transient($this->tokenKey($token, $formId), $state, self::TTL);
        $this->writeCookie($token, $this->cookieOptions(time() + self::TTL));
    }

    /**
     * Read a form's error state and consume it: the transient is deleted and
     * the cookie expired, so reloading the ?oriel-errors URL renders a plain
     * form. Returns null when there is nothing (or nothing valid) to read.
     */
    public function take(string $formId): ?array
    {
        if (array_key_exists($formId, $this->readState)) {
            return $this->readState[$formId];
        }

        $key = $this->keyForVisitor($formId);
        $stored = $key === null ? false : get_transient($key);

        if ($key !== null) {
            delete_transient($key);
        }

        $this->clearCookie();

        return $this->readState[$formId] = is_array($stored) ? $stored : null;
    }

    /**
     * Consume the state named by ?oriel-errors, before any output.
     *
     * Hooked on template_redirect: expiring the cookie needs the headers, and
     * by the time a form renders inside the content the response body has
     * already started. FormRenderer's later read shares this one.
     *
     * State is consumed whether or not the page turns out to render that form
     * — the redirect always lands back on the page that was submitted.
     */
    public function consumeRequestState(): void
    {
        $formId = $_GET['oriel-errors'] ?? '';

        // Only a plain string names a form; ?oriel-errors[]= is noise.
        if (!is_string($formId) || $formId === '') {
            return;
        }

        // What renders next carries this visitor's own errors, so no cache may
        // store it. The Set-Cookie clearing the token already stops most
        // full-page caches; say it outright for the ones that ignore cookies
        // or key without the query string.
        nocache_headers();

        $this->take($formId);
    }

    /**
     * The transient key for whoever is making this request, or null when an
     * anonymous visitor carries no usable token.
     */
    private function keyForVisitor(string $formId): ?string
    {
        if (is_user_logged_in()) {
            return $this->userKey($formId);
        }

        $token = $_COOKIE[self::COOKIE_NAME] ?? '';

        // Wrong shape means junk or tampering — never build a key from it.
        if (!is_string($token) || !preg_match('/^[a-f0-9]{32}$/', $token)) {
            return null;
        }

        return $this->tokenKey($token, $formId);
    }

    private function userKey(string $formId): string
    {
        return self::KEY_PREFIX . get_current_user_id() . '_' . $formId;
    }

    private function tokenKey(string $token, string $formId): string
    {
        return self::KEY_PREFIX . $token . '_' . $formId;
    }

    private function clearCookie(): void
    {
        if (!isset($_COOKIE[self::COOKIE_NAME])) {
            return;
        }

        unset($_COOKIE[self::COOKIE_NAME]);
        $this->writeCookie('', $this->cookieOptions(time() - HOUR_IN_SECONDS));
    }

    /**
     * @return array<string, mixed> setcookie() options.
     */
    private function cookieOptions(int $expires): array
    {
        return [
            'expires'  => $expires,
            'path'     => defined('COOKIEPATH') && COOKIEPATH ? COOKIEPATH : '/',
            'domain'   => defined('COOKIE_DOMAIN') && COOKIE_DOMAIN ? COOKIE_DOMAIN : '',
            'secure'   => is_ssl(),
            'httponly' => true,
            // Lax: the cookie has to survive the cross-request POST → 302 → GET
            // round trip, which Strict would drop.
            'samesite' => 'Lax',
        ];
    }

    /**
     * Seam over setcookie(), overridden in unit tests — under the CLI SAPI the
     * real call is an unobservable no-op.
     *
     * @param array<string, mixed> $options
     */
    protected function writeCookie(string $value, array $options): void
    {
        if (headers_sent()) {
            return;
        }

        setcookie(self::COOKIE_NAME, $value, $options);
    }
}
