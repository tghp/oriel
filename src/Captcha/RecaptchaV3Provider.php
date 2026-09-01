<?php

namespace Oriel\Captcha;

/**
 * Google reCAPTCHA v3: score-based, no widget. The token is minted at submit
 * time client-side; verification passes only when Google reports success, the
 * score clears the field's threshold, and the action matches what the client
 * declared.
 */
class RecaptchaV3Provider implements CaptchaProviderInterface
{
    private const VERIFY_URL = 'https://www.google.com/recaptcha/api/siteverify';

    public const DEFAULT_THRESHOLD = 0.5;
    public const DEFAULT_ACTION = 'submit';

    public function verify(string $token, string $secret, array $config = []): bool
    {
        $response = wp_remote_post(self::VERIFY_URL, [
            'body' => [
                'secret'   => $secret,
                'response' => $token,
            ],
        ]);

        if (is_wp_error($response)) {
            return false;
        }

        $body = json_decode(wp_remote_retrieve_body($response), true);

        if (empty($body['success'])) {
            return false;
        }

        // A missing score fails closed rather than passing a response that
        // doesn't look like v3's.
        $threshold = isset($config['threshold']) ? (float) $config['threshold'] : self::DEFAULT_THRESHOLD;
        $score = isset($body['score']) ? (float) $body['score'] : -1.0;

        if ($score < $threshold) {
            return false;
        }

        $action = $config['action'] ?? self::DEFAULT_ACTION;

        return ($body['action'] ?? '') === $action;
    }
}
