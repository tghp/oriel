<?php

use Oriel\ErrorState;
use Oriel\FeedbackEndpoint;
use Oriel\FormRegistry;

/**
 * What a failed contact submission left behind. `_captcha_token` rides along
 * in the submitted data — it is posted under `oriel[...]` like any field, but
 * it is not one, and must never come back out.
 */
const FEEDBACK_STATE = [
    'errors' => ['email' => 'Email is required.'],
    'values' => ['name' => 'Ada', 'email' => '', '_captcha_token' => 'tok'],
];

const FEEDBACK_CONFIRMATION = 'Thanks — we got it.';

/**
 * A registry holding one `contact` form: two fields and a confirmation.
 */
function feedbackRegistry(): FormRegistry
{
    add_filter('oriel_forms', fn (array $forms): array => $forms + [
        'contact' => [
            'title'   => 'Contact',
            'options' => ['confirmation' => FEEDBACK_CONFIRMATION],
            'fields'  => [
                ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
                ['id' => 'email', 'name' => 'Email', 'type' => 'email'],
            ],
        ],
    ]);

    return new FormRegistry();
}

/**
 * The endpoint under test, reading through an ErrorState whose cookie writes
 * are observable.
 *
 * @return array{0: FeedbackEndpoint, 1: ErrorStateSpy}
 */
function feedbackEndpoint(): array
{
    $errorState = new ErrorStateSpy();

    return [new FeedbackEndpoint(feedbackRegistry(), $errorState), $errorState];
}

/**
 * Store error state as a failed anonymous submission would, and hand the
 * visitor the token cookie it minted.
 */
function storeFeedbackState(string $formId = 'contact'): void
{
    $submission = new ErrorStateSpy();
    $submission->store($formId, FEEDBACK_STATE);

    $_COOKIE[ErrorState::COOKIE_NAME] = $submission->lastCookieValue();
}

describe('error feedback', function () {
    it('hands back the errors and values the submission left', function () {
        storeFeedbackState();
        [$endpoint] = feedbackEndpoint();

        $body = $endpoint->respond('contact')->get_data();

        expect($body['success'])->toBeTrue();
        expect($body['errors'])->toBe(['email' => 'Email is required.']);
        expect($body['values'])->toBe(['name' => 'Ada', 'email' => '']);
    });

    it('returns only values the form has a field for', function () {
        storeFeedbackState();
        [$endpoint] = feedbackEndpoint();

        // Parity with the server render, which resolves values per configured
        // field: a captcha token is submitted data, not a form value.
        expect($endpoint->respond('contact')->get_data()['values'])
            ->not->toHaveKey('_captcha_token');
    });

    it('consumes the state, leaving nothing for a second read', function () {
        storeFeedbackState();
        [$endpoint, $errorState] = feedbackEndpoint();

        $endpoint->respond('contact');

        // Read-once: the transient is gone and the token cookie expired, so a
        // reload of the same URL hydrates nothing.
        expect(wp_stubs_transients())->toBe([]);
        expect($errorState->cookieWrites[0]['value'])->toBe('');

        expect((new FeedbackEndpoint(feedbackRegistry(), new ErrorStateSpy()))
            ->respond('contact')->get_data()['errors'])->toBe([]);
    });

    it('answers with empty feedback when there is no state', function () {
        [$endpoint] = feedbackEndpoint();

        $body = $endpoint->respond('contact')->get_data();

        // The client treats this as "nothing to do" and renders nothing —
        // the server already consumed the state, or it expired.
        expect($body['success'])->toBeTrue();
        expect($body['errors'])->toBe([]);
        expect($body['values'])->toBe([]);
    });

    it('reads the user-keyed state for a logged-in visitor, without a cookie', function () {
        wp_stubs_set_current_user(7);
        (new ErrorStateSpy())->store('contact', FEEDBACK_STATE);

        [$endpoint, $errorState] = feedbackEndpoint();
        $body = $endpoint->respond('contact')->get_data();

        // Logged-in REST requests carry the wp_rest nonce so core keeps the
        // user; the state is keyed by their ID and no cookie is involved.
        expect($body['errors'])->toBe(['email' => 'Email is required.']);
        expect($errorState->cookieWrites)->toBe([]);
    });

    it('cannot read another visitor\'s state', function () {
        storeFeedbackState();
        $_COOKIE[ErrorState::COOKIE_NAME] = str_repeat('b', 32);

        [$endpoint] = feedbackEndpoint();

        expect($endpoint->respond('contact')->get_data()['errors'])->toBe([]);
    });
});

describe('confirmation feedback', function () {
    it('returns the form\'s confirmation message', function () {
        [$endpoint] = feedbackEndpoint();

        // One endpoint covers both flows: the success path has no state to
        // consume, just the message the server render would have printed.
        expect($endpoint->respond('contact')->get_data()['message'])
            ->toBe(FEEDBACK_CONFIRMATION);
    });
});

describe('the response itself', function () {
    it('tells caches never to store it', function () {
        [$endpoint] = feedbackEndpoint();

        $endpoint->respond('contact');

        expect(wp_stubs_nocache_calls())->toBe(1);
    });

    it('rejects an unknown form', function () {
        [$endpoint] = feedbackEndpoint();

        expect($endpoint->respond('nope')->get_status())->toBe(404);
    });

    it('rejects a missing form ID', function () {
        [$endpoint] = feedbackEndpoint();

        expect($endpoint->respond('')->get_status())->toBe(400);
    });

    it('never consumes state for a request it rejects', function () {
        storeFeedbackState();
        [$endpoint] = feedbackEndpoint();

        $endpoint->respond('nope');

        expect(wp_stubs_transients())->not->toBe([]);
    });
});
