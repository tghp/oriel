<?php

namespace Oriel\Captcha;

interface CaptchaProviderInterface
{
    /**
     * Verify a captcha token against the provider's API.
     *
     * @param string $token  The token from the client-side widget.
     * @param string $secret The server-side secret key.
     * @param array  $config The captcha field's configuration, for providers
     *                       with per-form verification options (e.g. the
     *                       reCAPTCHA v3 score threshold).
     * @return bool True if verification passed.
     */
    public function verify(string $token, string $secret, array $config = []): bool;
}
