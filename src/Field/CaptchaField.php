<?php

namespace Oriel\Field;

class CaptchaField extends AbstractField
{
    /**
     * Google's required disclosure when the reCAPTCHA badge is hidden:
     * https://developers.google.com/recaptcha/docs/faq
     */
    private const V3_DISCLOSURE =
        'This site is protected by reCAPTCHA and the Google '
        . '<a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> and '
        . '<a href="https://policies.google.com/terms" target="_blank" rel="noopener noreferrer">Terms of Service</a> apply.';

    /** Whether the badge-hiding CSS has been queued this request. */
    private static bool $badgeCssAdded = false;

    protected function getType(): string
    {
        return 'captcha';
    }

    public function isTransient(): bool
    {
        return true;
    }

    /**
     * The widget div this type routes the input class filter onto is not a
     * control — it keeps its compat token but takes no `oriel-field__control`.
     *
     * {@inheritdoc}
     */
    protected function isControl(): bool
    {
        return false;
    }

    /**
     * {@inheritdoc}
     */
    public function validate(array $field, $value): ?string
    {
        return null;
    }

    /**
     * {@inheritdoc}
     */
    public function sanitize(array $field, $value)
    {
        return '';
    }

    /**
     * Override label rendering to produce a screen-reader-only label.
     */
    protected function renderLabel(array $field, string $formId): string
    {
        $labelText = !empty($field['name']) ? $field['name'] : 'Verification';
        $inputId = $this->getInputId($field, $formId);
        $labelId = $inputId . '-label';

        return '<label id="' . esc_attr($labelId) . '" class="oriel-field__label screen-reader-text">'
            . esc_html($labelText)
            . '</label>';
    }

    protected function renderInput(array $field, $value, string $formId): string
    {
        $provider = $field['provider'] ?? '';
        $sitekey = $field['sitekey'] ?? '';

        if (!$provider || !$sitekey) {
            return '';
        }

        $this->enqueueProviderScript($provider, $sitekey);

        $isV3 = $provider === 'recaptcha_v3';

        // v3 injects a fixed badge instead of rendering a widget. Hiding it
        // (`'badge' => false`) is allowed only alongside Google's disclosure
        // text, which then renders where the widget would have been.
        $showBadge = !$isV3 || !isset($field['badge']) || $field['badge'];

        if (!$showBadge) {
            $this->addBadgeHidingCss();
        }

        // oriel.js targets .oriel-captcha, so the filtered class is appended
        // rather than replacing it.
        $class = 'oriel-captcha';
        $inputClass = $this->getControlClass($field, $formId);

        if ($inputClass) {
            $class .= ' ' . $inputClass;
        }

        $html = '<div class="' . esc_attr($class) . '"';
        $html .= ' data-captcha-provider="' . esc_attr($provider) . '"';
        $html .= ' data-captcha-sitekey="' . esc_attr($sitekey) . '"';

        if ($isV3) {
            $action = $field['action'] ?? \Oriel\Captcha\RecaptchaV3Provider::DEFAULT_ACTION;
            $html .= ' data-captcha-action="' . esc_attr($action) . '"';
        }

        $html .= '>';

        if (!$showBadge) {
            $html .= '<p class="oriel-captcha__disclosure">' . self::V3_DISCLOSURE . '</p>';
        }

        $html .= '</div>';
        $html .= '<input type="hidden" name="oriel[_captcha_token]" value="" />';

        return $html;
    }

    private function enqueueProviderScript(string $provider, string $sitekey): void
    {
        $url = $this->getSdkUrl($provider, $sitekey);

        if (!$url) {
            return;
        }

        $handle = 'oriel-captcha-' . $provider;

        wp_enqueue_script($handle, $url, ['oriel'], null, true);
    }

    /**
     * The provider SDK URL. v2-style providers render explicitly via the
     * onload callback; v3's script wants the sitekey in the URL itself.
     */
    private function getSdkUrl(string $provider, string $sitekey): ?string
    {
        switch ($provider) {
            case 'recaptcha':
                return 'https://www.google.com/recaptcha/api.js?onload=orielCaptchaReady&render=explicit';
            case 'recaptcha_v3':
                return 'https://www.google.com/recaptcha/api.js?onload=orielCaptchaReady&render=' . rawurlencode($sitekey);
            case 'turnstile':
                return 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=orielCaptchaReady&render=explicit';
        }

        return null;
    }

    /**
     * Hide the v3 badge. Attached as inline CSS on its own src-less handle
     * since the plugin ships no frontend stylesheet; once per request.
     */
    private function addBadgeHidingCss(): void
    {
        if (self::$badgeCssAdded) {
            return;
        }

        self::$badgeCssAdded = true;

        wp_register_style('oriel-captcha', false, [], ORIEL_VERSION);
        wp_enqueue_style('oriel-captcha');
        wp_add_inline_style('oriel-captcha', '.grecaptcha-badge{visibility:hidden;}');
    }
}
