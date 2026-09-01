<?php

use Oriel\Captcha\RecaptchaV3Provider;

function v3Response(array $body): array
{
    return ['body' => json_encode($body)];
}

describe('verification request', function () {
    it('posts the secret and token to the siteverify endpoint', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.9, 'action' => 'submit']));

        (new RecaptchaV3Provider())->verify('the-token', 'the-secret');

        $requests = wp_stubs_http_requests();

        expect($requests)->toHaveCount(1)
            ->and($requests[0]['url'])->toBe('https://www.google.com/recaptcha/api/siteverify')
            ->and($requests[0]['args']['body'])->toBe([
                'secret'   => 'the-secret',
                'response' => 'the-token',
            ]);
    });

    it('fails when the request errors', function () {
        wp_stubs_queue_http_response(new WP_Error());

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeFalse();
    });

    it('fails when Google reports failure regardless of score', function () {
        wp_stubs_queue_http_response(v3Response(['success' => false, 'score' => 0.9, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeFalse();
    });
});

describe('score threshold', function () {
    it('passes a score above the default threshold', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.9, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeTrue();
    });

    it('passes a score equal to the threshold', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.5, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeTrue();
    });

    it('fails a score below the default threshold', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.3, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeFalse();
    });

    it('honours a per-field threshold', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.6, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret', ['threshold' => 0.7]))->toBeFalse();
    });

    it('fails closed when the response carries no score', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'action' => 'submit']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret', ['threshold' => 0.0]))->toBeFalse();
    });
});

describe('action matching', function () {
    it('fails when the token was minted for a different action', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.9, 'action' => 'login']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeFalse();
    });

    it('matches a per-field action', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.9, 'action' => 'contact']));

        expect((new RecaptchaV3Provider())->verify('token', 'secret', ['action' => 'contact']))->toBeTrue();
    });

    it('fails when the response carries no action', function () {
        wp_stubs_queue_http_response(v3Response(['success' => true, 'score' => 0.9]));

        expect((new RecaptchaV3Provider())->verify('token', 'secret'))->toBeFalse();
    });
});
