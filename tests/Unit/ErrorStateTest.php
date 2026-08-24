<?php

use Oriel\ErrorState;

/**
 * The state a failed submission hands to the next render.
 *
 * One ErrorStateSpy stands for one request: the class holds a per-request
 * instance (Plugin owns it), so a second instance is a second request.
 */
const ERROR_STATE = [
    'errors' => ['email' => 'Email is required.'],
    'values' => ['name' => 'Ada'],
];

describe('logged-in visitors', function () {
    beforeEach(function () {
        wp_stubs_set_current_user(7);
    });

    it('keys state by user ID and sets no cookie', function () {
        $state = new ErrorStateSpy();

        $state->store('contact', ERROR_STATE);

        expect(wp_stubs_transients()['oriel_state_7_contact'])->toBe(ERROR_STATE);
        expect($state->cookieWrites)->toBe([]);
    });

    it('takes the state back and consumes the transient', function () {
        (new ErrorStateSpy())->store('contact', ERROR_STATE);

        expect((new ErrorStateSpy())->take('contact'))->toBe(ERROR_STATE);
        expect(wp_stubs_transients())->not->toHaveKey('oriel_state_7_contact');
    });

    it('ignores state stored for another form', function () {
        (new ErrorStateSpy())->store('contact', ERROR_STATE);

        expect((new ErrorStateSpy())->take('newsletter'))->toBeNull();
    });
});

describe('anonymous visitors', function () {
    it('mints a token cookie and keys the state by it', function () {
        $state = new ErrorStateSpy();

        $state->store('contact', ERROR_STATE);

        $token = $state->lastCookieValue();
        expect($token)->toMatch('/^[a-f0-9]{32}$/');
        expect(wp_stubs_transients()["oriel_state_{$token}_contact"])->toBe(ERROR_STATE);
    });

    it('mints a different token each time', function () {
        $first = new ErrorStateSpy();
        $second = new ErrorStateSpy();

        $first->store('contact', ERROR_STATE);
        $second->store('contact', ERROR_STATE);

        expect($second->lastCookieValue())->not->toBe($first->lastCookieValue());
    });

    it('sets the cookie HttpOnly, SameSite=Lax and expiring with the transient', function () {
        $state = new ErrorStateSpy();

        $state->store('contact', ERROR_STATE);

        $options = $state->cookieWrites[0]['options'];
        expect($options['httponly'])->toBeTrue();
        expect($options['samesite'])->toBe('Lax');
        expect($options['secure'])->toBeFalse();
        expect($options['path'])->toBe('/');
        expect($options['expires'])->toBeGreaterThan(time());
        expect($options['expires'])->toBeLessThanOrEqual(time() + ErrorState::TTL);
    });

    it('marks the cookie Secure over HTTPS', function () {
        $_SERVER['HTTPS'] = 'on';
        $state = new ErrorStateSpy();

        $state->store('contact', ERROR_STATE);

        expect($state->cookieWrites[0]['options']['secure'])->toBeTrue();
    });

    it('takes the state back using the token in the cookie', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = storeAnonymousState('contact');

        expect((new ErrorStateSpy())->take('contact'))->toBe(ERROR_STATE);
    });

    it('consumes the transient and expires the cookie once taken', function () {
        $token = storeAnonymousState('contact');
        $_COOKIE[ErrorState::COOKIE_NAME] = $token;

        $reader = new ErrorStateSpy();
        $reader->take('contact');

        expect(wp_stubs_transients())->not->toHaveKey("oriel_state_{$token}_contact");
        expect($reader->cookieWrites[0]['value'])->toBe('');
        expect($reader->cookieWrites[0]['options']['expires'])->toBeLessThan(time());
        expect($_COOKIE)->not->toHaveKey(ErrorState::COOKIE_NAME);
    });

    it('returns null and touches no cookie when the visitor has no token', function () {
        $reader = new ErrorStateSpy();

        expect($reader->take('contact'))->toBeNull();
        expect($reader->cookieWrites)->toBe([]);
    });

    it('returns null for a token that never stored anything', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = str_repeat('a', 32);

        expect((new ErrorStateSpy())->take('contact'))->toBeNull();
    });

    it('rejects a malformed token without reading a transient', function () {
        // A token of the wrong shape is junk or tampering — never let it reach
        // the transient key.
        $_COOKIE[ErrorState::COOKIE_NAME] = '../../etc/passwd';
        set_transient('oriel_state_../../etc/passwd_contact', ERROR_STATE, 300);

        expect((new ErrorStateSpy())->take('contact'))->toBeNull();
        expect(wp_stubs_transients())->toHaveKey('oriel_state_../../etc/passwd_contact');
    });
});

describe('reading once', function () {
    it('serves the same request a second time from what it already read', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = storeAnonymousState('contact');

        // The consume-on-template_redirect pass reads first; the renderer reads
        // later in the same request and must still see the state.
        $request = new ErrorStateSpy();
        $request->take('contact');

        expect($request->take('contact'))->toBe(ERROR_STATE);
    });

    it('has nothing left for the next request', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = storeAnonymousState('contact');
        (new ErrorStateSpy())->take('contact');

        // The cookie is gone (expired above) and so is the transient — a reload
        // of the ?oriel-errors URL shows a plain form.
        expect((new ErrorStateSpy())->take('contact'))->toBeNull();
    });
});

describe('consumeRequestState', function () {
    it('consumes the form named by ?oriel-errors', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = storeAnonymousState('contact');
        $_GET['oriel-errors'] = 'contact';

        $request = new ErrorStateSpy();
        $request->consumeRequestState();

        // Consumed early, then handed to the renderer's later read.
        expect(wp_stubs_transients())->toBe([]);
        expect($request->take('contact'))->toBe(ERROR_STATE);
    });

    it('tells caches never to store the error response', function () {
        // A cache that keys without the query string, or ignores the
        // Set-Cookie clearing the token, would otherwise serve one visitor's
        // errors to everyone.
        $_GET['oriel-errors'] = 'contact';

        (new ErrorStateSpy())->consumeRequestState();

        expect(wp_stubs_nocache_calls())->toBe(1);
    });

    it('does nothing without the query arg', function () {
        $_COOKIE[ErrorState::COOKIE_NAME] = storeAnonymousState('contact');

        $request = new ErrorStateSpy();
        $request->consumeRequestState();

        expect(wp_stubs_transients())->not->toBe([]);
        expect($request->cookieWrites)->toBe([]);
        expect(wp_stubs_nocache_calls())->toBe(0);
    });

    it('ignores a query arg that is not a form name', function () {
        $_GET['oriel-errors'] = ['contact'];

        $request = new ErrorStateSpy();
        $request->consumeRequestState();

        expect($request->cookieWrites)->toBe([]);
        expect(wp_stubs_nocache_calls())->toBe(0);
    });
});

/**
 * Store ERROR_STATE as an anonymous visitor's failed submission would, and
 * return the token its cookie carries.
 */
function storeAnonymousState(string $formId): string
{
    $submission = new ErrorStateSpy();
    $submission->store($formId, ERROR_STATE);

    return $submission->lastCookieValue();
}
