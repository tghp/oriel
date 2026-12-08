<?php
/**
 * Plugin Name: Oriel Test Fixtures
 * Description: Forms and security tuning for the Oriel E2E suite. Only active
 *              when ORIEL_TEST is defined (the test compose stack sets it).
 */

// Hard guard: never do anything outside the test environment.
if (! defined('ORIEL_TEST') || ! ORIEL_TEST) {
    return;
}

/*
 * Security defaults tuned for test speed. Applied at the default priority so
 * per-request header overrides (below, priority 20) win.
 */
add_filter('oriel_security_min_time', fn () => 0);
add_filter('oriel_security_rate_limit', fn () => 9999);

/*
 * Per-request override via the X-Oriel-Test header. Its value is JSON; the only
 * honored keys are the four integer security knobs. Each present key registers
 * the matching oriel_security_* filter at priority 20 so it beats the defaults.
 * Malformed JSON is ignored silently.
 */
$orielTestRaw = $_SERVER['HTTP_X_ORIEL_TEST'] ?? '';

if ($orielTestRaw !== '') {
    $orielTestOverrides = json_decode($orielTestRaw, true);

    if (is_array($orielTestOverrides)) {
        foreach (['min_time', 'max_time', 'rate_limit', 'rate_window'] as $knob) {
            if (! isset($orielTestOverrides[$knob])) {
                continue;
            }

            $value = (int) $orielTestOverrides[$knob];

            add_filter("oriel_security_{$knob}", fn () => $value, 20);
        }
    }
}

/*
 * Let rate-limit tests carry their own client identity. Each test sends a
 * distinct X-Oriel-Test-IP so buckets don't bleed across tests. ClientIp reads
 * the header named here from $_SERVER (HTTP_X_ORIEL_TEST_IP).
 */
add_filter('oriel_trusted_ip_header', fn () => 'X-Oriel-Test-IP');

// WordPress defaults the From to wordpress@{host} = wordpress@localhost,
// which PHPMailer rejects as an invalid address — silently failing every
// wp_mail(). Use a routable-looking sender.
add_filter('wp_mail_from', fn () => 'wordpress@example.test');

// Route all mail to Mailpit so tests can assert on delivered messages.
add_action('phpmailer_init', function ($phpmailer): void {
    $phpmailer->isSMTP();
    $phpmailer->Host = 'mailpit';
    $phpmailer->Port = 1025;
    $phpmailer->SMTPAuth = false;
    $phpmailer->SMTPSecure = '';
    $phpmailer->SMTPAutoTLS = false;
});

/*
 * Observation channel for the REST identity regression (issue #1): stamp the
 * pipeline-time user ID onto each security_min_ajax submission so specs can
 * assert who oriel_after_process_* handlers ran as.
 */
add_action('oriel_after_process_security_min_ajax', function ($postId): void {
    update_post_meta($postId, '_oriel_test_user_id', (string) get_current_user_id());
});

/*
 * Observation channel for the submission-viewer specs (issue #11): a sentinel
 * stored value the filter rewrites into markup, so a spec can prove the filter
 * reaches the viewer and that the viewer escapes whatever it returns.
 */
add_filter('oriel_admin_display_value', function ($value, $field, $postId) {
    if ($value !== 'ORIEL_FILTER_ME') {
        return $value;
    }

    return '<em>filtered ' . ($field['id'] ?? 'unknown') . '</em>';
}, 10, 3);

/*
 * A required checkbox can't fail Oriel's own required check: the hidden
 * value="0" companion means an unchecked box still POSTs a non-empty value. The
 * error-markup specs need a checkbox that does fail, so force one through the
 * public validation filter rather than reaching into the plugin.
 */
add_filter('oriel_validate_compat_tghpmb_choices', function (array $errors, array $data): array {
    if (empty($data['agree'])) {
        $errors['agree'] = 'Agree is required.';
    }

    return $errors;
}, 10, 2);

// Register the fixture forms.
add_filter('oriel_forms', function (array $forms): array {
    // Shared field set for the two kitchen-sink variants — one field per
    // non-captcha type. Rebuilt per form so the arrays stay independent.
    $kitchenSinkFields = fn (): array => [
        ['id' => 'name',           'name' => 'Name',    'type' => 'text',     'required' => true, 'email' => true],
        ['id' => 'email',          'name' => 'Email',   'type' => 'email',    'required' => true, 'email' => true],
        ['id' => 'message',        'name' => 'Message', 'type' => 'textarea', 'email' => true],
        ['id' => 'agree',          'name' => 'Agree',   'type' => 'checkbox', 'desc' => 'I agree to the terms', 'email' => true],
        [
            'id'      => 'topic',
            'name'    => 'Topic',
            'type'    => 'select',
            'options' => ['general' => 'General', 'support' => 'Support', 'sales' => 'Sales'],
            'email'   => true,
        ],
        [
            'id'      => 'contact_method',
            'name'    => 'Preferred contact method',
            'type'    => 'radio',
            'options' => ['email' => 'Email', 'phone' => 'Phone'],
            'email'   => true,
        ],
        ['id' => 'source', 'name' => 'Source', 'type' => 'hidden', 'std' => 'fixture-default'],
    ];

    $forms['kitchen_sink'] = [
        'title'   => 'Kitchen Sink',
        'options' => [
            'ajax'         => false,
            'confirmation' => 'Thanks — your kitchen_sink submission was received.',
            'email'        => ['email' => 'kitchen_sink@example.test', 'title' => 'Oriel Test: kitchen_sink'],
        ],
        'fields' => $kitchenSinkFields(),
    ];

    $forms['kitchen_sink_ajax'] = [
        'title'   => 'Kitchen Sink (AJAX)',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your kitchen_sink_ajax submission was received.',
            'email'        => ['email' => 'kitchen_sink_ajax@example.test', 'title' => 'Oriel Test: kitchen_sink_ajax'],
        ],
        'fields' => $kitchenSinkFields(),
    ];

    $forms['security_min'] = [
        'title'   => 'Security Min',
        'options' => [
            'ajax'         => false,
            'confirmation' => 'Thanks — your security_min submission was received.',
            'email'        => ['email' => 'security_min@example.test', 'title' => 'Oriel Test: security_min'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'required' => true, 'email' => true],
        ],
    ];

    $forms['security_min_ajax'] = [
        'title'   => 'Security Min (AJAX)',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your security_min_ajax submission was received.',
            'email'        => ['email' => 'security_min_ajax@example.test', 'title' => 'Oriel Test: security_min_ajax'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'required' => true, 'email' => true],
        ],
    ];

    // `class` on the form and on the message field are here on purpose: compat
    // appends its Meta Box tokens, so developer-supplied classes must survive
    // into compat output too.
    $forms['compat_tghpmb'] = [
        'title'   => 'Compat tghpmb',
        'options' => [
            'ajax'          => false,
            'compat'        => 'tghpmb',
            'compat_prefix' => '_tghptest_',
            'class'         => 'contact-block',
            'submit_class'  => 'rwmb-button button button--blue-dark',
            'confirmation'  => 'Thanks — your compat_tghpmb submission was received.',
            'email'         => ['email' => 'compat_tghpmb@example.test', 'title' => 'Oriel Test: compat_tghpmb'],
        ],
        'fields' => [
            ['id' => 'email',   'name' => 'Email',   'type' => 'email', 'required' => true, 'email' => true, 'placeholder' => 'Email'],
            ['id' => 'message', 'name' => 'Message', 'type' => 'text',  'required' => true, 'email' => true, 'placeholder' => 'Message', 'class' => 'message-field'],
        ],
    ];

    // Same compat config as compat_tghpmb but AJAX, so the specs can compare
    // the banner oriel.js builds against the one PHP renders.
    $forms['compat_tghpmb_ajax'] = [
        'title'   => 'Compat tghpmb (AJAX)',
        'options' => [
            'ajax'          => true,
            'compat'        => 'tghpmb',
            'compat_prefix' => '_tghptest_',
            'submit_class'  => 'rwmb-button button button--blue-dark',
            'confirmation'  => 'Thanks — your compat_tghpmb_ajax submission was received.',
            'email'         => ['email' => 'compat_tghpmb_ajax@example.test', 'title' => 'Oriel Test: compat_tghpmb_ajax'],
        ],
        'fields' => [
            ['id' => 'email',   'name' => 'Email',   'type' => 'email', 'required' => true, 'email' => true, 'placeholder' => 'Email'],
            ['id' => 'message', 'name' => 'Message', 'type' => 'text',  'required' => true, 'email' => true, 'placeholder' => 'Message'],
        ],
    ];

    // Compat form whose fields are multi-control (a radio group) and
    // hand-written outside the shared attribute builder (radio + checkbox), so
    // the error-markup specs can prove every control in a failed field gets
    // marked. Non-AJAX: the AJAX path finds a field wrapper by
    // .oriel-field--{inputId}, which a checkbox wrapper doesn't carry (#16).
    $forms['compat_tghpmb_choices'] = [
        'title'   => 'Compat tghpmb (Choices)',
        'options' => [
            'ajax'          => false,
            'compat'        => 'tghpmb',
            'compat_prefix' => '_tghptest_',
            'confirmation'  => 'Thanks — your compat_tghpmb_choices submission was received.',
            'email'         => ['email' => 'compat_tghpmb_choices@example.test', 'title' => 'Oriel Test: compat_tghpmb_choices'],
        ],
        'fields' => [
            [
                'id'       => 'contact_method',
                'name'     => 'Preferred contact method',
                'type'     => 'radio',
                'required' => true,
                'options'  => ['email' => 'Email', 'phone' => 'Phone'],
                'email'    => true,
            ],
            ['id' => 'agree', 'name' => 'Agree', 'type' => 'checkbox', 'required' => true, 'desc' => 'I agree to the terms', 'email' => true],
        ],
    ];

    $forms['captcha_turnstile'] = [
        'title'   => 'Captcha Turnstile',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your captcha_turnstile submission was received.',
            'email'        => ['email' => 'captcha_turnstile@example.test', 'title' => 'Oriel Test: captcha_turnstile'],
        ],
        'fields' => [
            ['id' => 'name',  'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
            [
                'id'       => 'captcha',
                'type'     => 'captcha',
                'provider' => 'turnstile',
                // Cloudflare test keys: sitekey and secret that always pass.
                'sitekey'  => '1x00000000000000000000AA',
                'secret'   => '1x0000000000000000000000000000000AA',
            ],
        ],
    ];

    $forms['captcha_turnstile_fail'] = [
        'title'   => 'Captcha Turnstile (Fail)',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your captcha_turnstile_fail submission was received.',
            'email'        => ['email' => 'captcha_turnstile_fail@example.test', 'title' => 'Oriel Test: captcha_turnstile_fail'],
        ],
        'fields' => [
            ['id' => 'name',  'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
            [
                'id'       => 'captcha',
                'type'     => 'captcha',
                'provider' => 'turnstile',
                // Always-passes sitekey (so the widget yields a token) paired
                // with the always-fails secret (so server verification fails).
                'sitekey'  => '1x00000000000000000000AA',
                'secret'   => '2x0000000000000000000000000000000AA',
            ],
        ],
    ];

    $forms['captcha_recaptcha'] = [
        'title'   => 'Captcha reCAPTCHA',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your captcha_recaptcha submission was received.',
            'email'        => ['email' => 'captcha_recaptcha@example.test', 'title' => 'Oriel Test: captcha_recaptcha'],
        ],
        'fields' => [
            ['id' => 'name',  'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
            [
                'id'       => 'captcha',
                'type'     => 'captcha',
                'provider' => 'recaptcha',
                // Google's official reCAPTCHA v2 test pair (always passes).
                'sitekey'  => '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
                'secret'   => '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe',
            ],
        ],
    ];

    // reCAPTCHA v3 has no official always-pass test keys. The v2 test pair
    // loads the SDK fine but grecaptcha.execute() rejects it, so the token
    // stays empty and CaptchaStep rejects — the deterministic fail path.
    $forms['captcha_recaptcha_v3'] = [
        'title'   => 'Captcha reCAPTCHA v3',
        'options' => [
            'ajax'         => true,
            'confirmation' => 'Thanks — your captcha_recaptcha_v3 submission was received.',
            'email'        => ['email' => 'captcha_recaptcha_v3@example.test', 'title' => 'Oriel Test: captcha_recaptcha_v3'],
        ],
        'fields' => [
            ['id' => 'name',  'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
            [
                'id'       => 'captcha',
                'type'     => 'captcha',
                'provider' => 'recaptcha_v3',
                'sitekey'  => '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
                'secret'   => '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe',
            ],
        ],
    ];

    // Badge hidden (disclosure text renders instead), non-AJAX to exercise
    // the submit-time token hook on the native submit path.
    $forms['captcha_recaptcha_v3_nobadge'] = [
        'title'   => 'Captcha reCAPTCHA v3 (No Badge)',
        'options' => [
            'ajax'         => false,
            'confirmation' => 'Thanks — your captcha_recaptcha_v3_nobadge submission was received.',
            'email'        => ['email' => 'captcha_recaptcha_v3_nobadge@example.test', 'title' => 'Oriel Test: captcha_recaptcha_v3_nobadge'],
        ],
        'fields' => [
            ['id' => 'name',  'name' => 'Name',  'type' => 'text',  'required' => true, 'email' => true],
            ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'required' => true, 'email' => true],
            [
                'id'       => 'captcha',
                'type'     => 'captcha',
                'provider' => 'recaptcha_v3',
                'badge'    => false,
                'action'   => 'contact',
                'sitekey'  => '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI',
                'secret'   => '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe',
            ],
        ],
    ];

    $forms['redirect_form'] = [
        'title'   => 'Redirect Form',
        'options' => [
            'ajax'     => false,
            'redirect' => '/redirect-target/',
            'email'    => ['email' => 'redirect_form@example.test', 'title' => 'Oriel Test: redirect_form'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'required' => true, 'email' => true],
        ],
    ];

    $forms['redirect_form_ajax'] = [
        'title'   => 'Redirect Form (AJAX)',
        'options' => [
            'ajax'     => true,
            'redirect' => '/redirect-target/',
            'email'    => ['email' => 'redirect_form_ajax@example.test', 'title' => 'Oriel Test: redirect_form_ajax'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'required' => true, 'email' => true],
        ],
    ];

    $forms['delete_after'] = [
        'title'   => 'Delete After',
        'options' => [
            'ajax'                    => false,
            'delete_after_processing' => true,
            'confirmation'            => 'Thanks — your delete_after submission was received.',
            'email'                   => ['email' => 'delete_after@example.test', 'title' => 'Oriel Test: delete_after'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'required' => true, 'email' => true],
        ],
    ];

    // Plain form — the hide/toggle behavior comes from shortcode args on the
    // page, not from form config.
    $forms['toggle'] = [
        'title'   => 'Toggle',
        'options' => [
            'ajax'         => false,
            'confirmation' => 'Thanks — your toggle submission was received.',
            'email'        => ['email' => 'toggle@example.test', 'title' => 'Oriel Test: toggle'],
        ],
        'fields' => [
            ['id' => 'marker', 'name' => 'Marker', 'type' => 'text', 'email' => true],
        ],
    ];

    return $forms;
});
