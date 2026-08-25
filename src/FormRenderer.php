<?php

namespace Oriel;

class FormRenderer
{
    /**
     * @var bool Whether the script has been enqueued this request.
     */
    private static $scriptEnqueued = false;

    /**
     * @var array Form configuration from the registry.
     */
    private $config;

    /**
     * @var array Display arguments (from shortcode or direct call).
     */
    private $args;

    /**
     * @var string The form identifier.
     */
    private $formId;

    /**
     * @param array $config Form configuration array (from FormRegistry::get()).
     * @param array $args   Optional display/shortcode arguments.
     */
    public function __construct(array $config, array $args = [])
    {
        $this->config = $config;
        $this->args = $args;
        $this->formId = $args['id'] ?? '';
    }

    /**
     * Render the full form HTML.
     */
    public function render(): string
    {
        if (!self::$scriptEnqueued) {
            wp_enqueue_script('oriel');
            self::$scriptEnqueued = true;
        }

        $formId = $this->formId;

        do_action('oriel_form_render', $formId, $this->config);

        $options = $this->config['options'] ?? [];
        $fields = $this->config['fields'] ?? [];

        // Error state (values + errors) left by a previous failed submission.
        // Only when redirected back with ?oriel-errors — a plain render must
        // not go near the state cookie, or the page stops being cacheable.
        // ErrorState already consumed it on template_redirect; this read shares
        // that one.
        $state = $this->hasErrors()
            ? Plugin::instance()->getErrorState()->take($formId)
            : null;
        $stateValues = $state['values'] ?? [];
        $stateErrors = $state['errors'] ?? [];

        // Build wrapper classes.
        $wrapperClass = 'oriel-form oriel-form--' . esc_attr($formId);

        if (!empty($options['class'])) {
            $wrapperClass .= ' ' . esc_attr($options['class']);
        }

        $wrapperClass = apply_filters('oriel_form_wrapper_class', $wrapperClass, $formId, $this->config);

        $wrapperId = apply_filters('oriel_form_wrapper_id', 'oriel-' . esc_attr($formId), $formId, $this->config);

        // Banner class/attrs per message type. Resolved once: the server-side
        // banners below and the copy handed to oriel.js must agree.
        $banners = $this->getMessageBanners();

        // Start building HTML.
        $html = '<div';

        if ($wrapperId) {
            $html .= ' id="' . esc_attr($wrapperId) . '"';
        }

        // data-oriel-form-wrapper marks the wrapper for oriel.js whatever the
        // class and id filters have done to it — it is where AJAX banners get
        // inserted and what scroll-on-load targets, and a compat mode empties
        // the id (an id can't be appended to the way a class can).
        $html .= ' class="' . $wrapperClass . '"';
        $html .= ' data-oriel-form-wrapper="' . esc_attr($formId) . '">';

        // Optional title from args.
        if (!empty($this->args['title'])) {
            $titleClass = apply_filters('oriel_form_title_class', 'oriel-form__title', $formId, $this->config);
            $html .= '<h3 class="' . $titleClass . '">' . esc_html($this->args['title']) . '</h3>';
        }

        // Success message when ?oriel-submitted={formId} is present.
        if ($this->isSubmitted()) {
            $confirmation = $options['confirmation'] ?? 'Your submission has been received.';
            $html .= $this->renderMessageBanner($banners['success'], esc_html($confirmation));
        }

        // Error message when ?oriel-errors={formId} is present.
        if ($this->hasErrors()) {
            $html .= $this->renderMessageBanner(
                $banners['error'],
                'There were errors with your submission. Please correct them and try again.'
            );
        }

        $html .= apply_filters('oriel_form_before', '', $formId, $this->config);

        // Opening form.
        $formElementClass = apply_filters('oriel_form_element_class', 'oriel-form__form', $formId, $this->config);
        $formElementId = apply_filters('oriel_form_element_id', 'oriel-form-' . esc_attr($formId), $formId, $this->config);

        $formElementAttrs = apply_filters('oriel_form_element_attrs', [
            'novalidate'   => 'novalidate',
            'autocomplete' => 'off',
        ], $formId, $this->config);

        $html .= '<form method="post"';

        if ($formElementId) {
            $html .= ' id="' . esc_attr($formElementId) . '"';
        }

        $html .= ' class="' . $formElementClass . '" enctype="multipart/form-data"';

        if (!empty($options['ajax'])) {
            $html .= ' data-oriel-ajax="' . esc_attr(rest_url('oriel/v1/submit')) . '"';
        }

        // JS hooks. data-oriel-form marks the form for oriel.js whatever the
        // class filters have done to it; the has-value classes ride along so a
        // compat mode can add the naming its stylesheet expects, and
        // the message banner class/attrs and field error classes likewise, so
        // what oriel.js builds for the AJAX path is identical to what PHP
        // would have rendered.
        $hasValueClasses = $this->getHasValueClasses($formId);
        $fieldErrorClasses = FieldErrorClasses::forForm($formId);

        $html .= ' data-oriel-form="' . esc_attr($formId) . '"';
        $html .= ' data-oriel-has-value-input="' . esc_attr($hasValueClasses['input']) . '"';
        $html .= ' data-oriel-has-value-field="' . esc_attr($hasValueClasses['field']) . '"';
        // JSON_FORCE_OBJECT so an empty attrs map encodes as {} rather than [].
        $html .= ' data-oriel-messages="' . esc_attr(wp_json_encode($banners, JSON_FORCE_OBJECT)) . '"';
        $html .= ' data-oriel-field-errors="' . esc_attr(wp_json_encode($fieldErrorClasses)) . '"';

        $html .= $this->renderAttributes($formElementAttrs);
        $html .= '>';
        $html .= '<input type="hidden" name="oriel_form_id" value="' . esc_attr($formId) . '">';
        $html .= $this->renderSecurityFields($formId);

        $useFormFieldsWrapper = apply_filters('oriel_form_use_fields_wrapper', true, $formId, $this->config);

        if ($useFormFieldsWrapper) {
            // Opening wrapper for form fields.
            $formFieldsWrapperClass = apply_filters('oriel_form_fields_wrapper_class', 'oriel-form__fields', $formId, $this->config);
            $formFieldsWrapperAttrs = apply_filters('oriel_form_fields_wrapper_attrs', [], $formId, $this->config);
            $html .= '<div class="' . $formFieldsWrapperClass . '"';
            $html .= $this->renderAttributes($formFieldsWrapperAttrs);
            $html .= '>';
        }

        $html .= apply_filters('oriel_form_fields_before', '', $formId, $this->config);

        // Render each field.
        foreach ($fields as $field) {
            $type = $field['type'] ?? 'text';
            $fieldId = $field['id'] ?? '';

            $instance = Plugin::instance()->getFieldInstance($type);

            if (!$instance) {
                continue;
            }

            // Resolve the field value: error state takes priority, then `std` default.
            $value = null;

            if (isset($stateValues[$fieldId])) {
                $value = $stateValues[$fieldId];
            } elseif (isset($field['std'])) {
                $value = is_callable($field['std']) ? call_user_func($field['std']) : $field['std'];
            }

            // Attach the field's error, if the last submission gave it one.
            if (isset($stateErrors[$fieldId])) {
                $field['error'] = $stateErrors[$fieldId];
            }

            $fieldHtml = $instance->render($field, $value, $formId);
            $fieldHtml = apply_filters('oriel_field_html', $fieldHtml, $field, $formId);

            $html .= $fieldHtml;
        }

        $html .= apply_filters('oriel_form_fields_after', '', $formId, $this->config);

        if ($useFormFieldsWrapper) {
            // Closing wrapper for form fields.
            $html .= '</div>';
        }

        // Submit button.
        $submitText = $options['submit_text'] ?? 'Submit';
        $submitClass = $options['submit_class'] ?? '';

        $submitWrapperClass = apply_filters('oriel_form_submit_class', 'oriel-form__submit', $formId, $this->config);
        $submitInnerClass = apply_filters('oriel_form_submit_inner_class', 'oriel-form__submit-input', $formId, $this->config);

        $submitButtonAttrs = apply_filters('oriel_form_submit_button_attrs', [], $formId, $this->config);

        $submitHtml = '<div class="' . $submitWrapperClass . '">';
        $submitHtml .= '<div class="' . $submitInnerClass . '">';
        $submitHtml .= '<button type="submit"';

        if ($submitClass) {
            $submitHtml .= ' class="' . esc_attr($submitClass) . '"';
        }

        $submitHtml .= $this->renderAttributes($submitButtonAttrs);
        $submitHtml .= '>' . esc_html($submitText) . '</button>';
        $submitHtml .= '</div>';
        $submitHtml .= '</div>';

        $submitHtml = apply_filters('oriel_submit_button', $submitHtml, $formId, $this->config);

        $html .= apply_filters('oriel_form_submit_before', '', $formId, $this->config);
        $html .= $submitHtml;
        $html .= apply_filters('oriel_form_submit_after', '', $formId, $this->config);

        // Closing form.
        $html .= '</form>';

        $html .= apply_filters('oriel_form_after', '', $formId, $this->config);

        $html .= '</div>';

        // Wrap in hide pattern if requested.
        if (!empty($this->args['hide'])) {
            $html = $this->wrapHidden($html);
        }

        return apply_filters('oriel_form_html', $html, $formId, $this->config, $this->args);
    }

    /**
     * Render hidden security fields: conditional nonces, honeypot, timing token.
     */
    private function renderSecurityFields(string $formId): string
    {
        $html = '';

        // Nonces: only for logged-in users (avoids stale tokens under full-page caching).
        //
        // Emitted by hand rather than with wp_nonce_field(), which hardcodes the
        // input's id to its name with no filter to intervene: two forms on one
        // page would then share both nonce ids. Names stay as they are — they
        // are a contract (NonceCheck reads _oriel_nonce, core's REST cookie auth
        // reads _wpnonce) — so only the ids carry the form id.
        if (is_user_logged_in()) {
            $html .= $this->renderNonceInput('_oriel_nonce', 'oriel_submit_' . $formId);

            // The referer field wp_nonce_field() emitted alongside this nonce.
            $html .= wp_referer_field(false);

            // wp_rest nonce so REST cookie auth keeps the logged-in user on
            // AJAX submissions; without it core demotes the request to user 0.
            $html .= $this->renderNonceInput('_wpnonce', 'wp_rest');
        }

        // Honeypot: hidden field that bots fill but humans don't.
        $honeypotName = \Oriel\Security\HoneypotCheck::resolveFieldName($this->config);

        if ($honeypotName !== null) {
            $html .= '<div style="position:absolute;left:-9999px;" aria-hidden="true">';
            $html .= '<input type="text"';
            $html .= ' name="' . esc_attr($honeypotName) . '"';
            $html .= ' value=""';
            $html .= ' tabindex="-1"';
            $html .= ' autocomplete="off"';
            $html .= ' />';
            $html .= '</div>';
        }

        // Timing token: encoded timestamp to detect instant submissions.
        $html .= '<input type="hidden"';
        $html .= ' name="' . esc_attr(\Oriel\Security\TimingCheck::FIELD_NAME) . '"';
        $html .= ' value="' . esc_attr(base64_encode((string) time())) . '"';
        $html .= ' />';

        return $html;
    }

    /**
     * Render one hidden nonce input, named $name and id'd `{$name}_{$formId}`
     * so the same nonce in a second form on the page keeps a unique id.
     */
    private function renderNonceInput(string $name, string $action): string
    {
        $html = '<input type="hidden"';
        $html .= ' id="' . esc_attr($name . '_' . $this->formId) . '"';
        $html .= ' name="' . esc_attr($name) . '"';
        $html .= ' value="' . esc_attr(wp_create_nonce($action)) . '"';
        $html .= ' />';

        return $html;
    }

    /**
     * The class list and attributes each form-level message banner carries.
     * Both surfaces that build a banner — this renderer and oriel.js, which
     * receives this via data-oriel-messages — resolve it from here, so a
     * compat mode maps it in one place.
     *
     * @return array<string, array{class: string, attrs: array<string, string>}>
     */
    private function getMessageBanners(): array
    {
        $banners = [];

        foreach (['success', 'error'] as $type) {
            $banners[$type] = [
                'class' => apply_filters(
                    'oriel_form_message_class',
                    'oriel-form__message oriel-form__message--' . $type,
                    $this->formId,
                    $type
                ),
                'attrs' => apply_filters('oriel_form_message_attrs', [], $this->formId, $this->config, $type),
            ];
        }

        return $banners;
    }

    /**
     * Render one form-level message banner. $text arrives already escaped —
     * the caller decides, since the confirmation is developer-supplied and the
     * error string is a literal.
     *
     * @param array{class: string, attrs: array<string, string>} $banner
     */
    private function renderMessageBanner(array $banner, string $text): string
    {
        $html = '<div class="' . $banner['class'] . '"';
        $html .= $this->renderAttributes($banner['attrs']);
        $html .= '><p>' . $text . '</p></div>';

        return $html;
    }

    /**
     * Classes oriel.js applies to an input and its field wrapper while the
     * input is focused or holds a value (used for floating labels).
     *
     * @return array{input: string, field: string}
     */
    private function getHasValueClasses(string $formId): array
    {
        $classes = apply_filters('oriel_has_value_classes', [
            'input' => 'oriel-has-value',
            'field' => 'oriel-field--has-value',
        ], $formId, $this->config);

        return [
            'input' => $classes['input'] ?? '',
            'field' => $classes['field'] ?? '',
        ];
    }

    /**
     * Render an associative array as HTML attributes string.
     */
    private function renderAttributes(array $attrs): string
    {
        $parts = [];

        foreach ($attrs as $key => $value) {
            if ($value === true) {
                $parts[] = esc_attr($key);
            } elseif ($value !== false && $value !== null) {
                $parts[] = esc_attr($key) . '="' . esc_attr($value) . '"';
            }
        }

        if (empty($parts)) {
            return '';
        }

        return ' ' . implode(' ', $parts);
    }

    /**
     * Check if the form was successfully submitted (via query param).
     */
    private function isSubmitted(): bool
    {
        return isset($_GET['oriel-submitted']) && $_GET['oriel-submitted'] === $this->formId;
    }

    /**
     * Check if the form has errors (via query param).
     */
    private function hasErrors(): bool
    {
        return isset($_GET['oriel-errors']) && $_GET['oriel-errors'] === $this->formId;
    }

    /**
     * Wrap the form HTML in a toggle button + hidden div pattern.
     */
    private function wrapHidden(string $formHtml): string
    {
        $buttonLabel = $this->args['hide_button_label'] ?? 'Show Form';
        $buttonClass = $this->args['hide_button_class'] ?? '';

        $id = 'oriel-toggle-' . esc_attr($this->formId);

        $toggleClass = 'oriel-form__toggle' . ($buttonClass ? ' ' . esc_attr($buttonClass) : '');
        $toggleClass = apply_filters('oriel_form_toggle_class', $toggleClass, $this->formId);

        $html = '<button type="button"';
        $html .= ' class="' . $toggleClass . '"';
        $html .= ' aria-expanded="false"';
        $html .= ' aria-controls="' . $id . '"';
        $html .= '>' . esc_html($buttonLabel) . '</button>';

        $hiddenClass = apply_filters('oriel_form_hidden_class', 'oriel-form__hidden', $this->formId);
        $html .= '<div id="' . $id . '" class="' . $hiddenClass . '" hidden>';
        $html .= $formHtml;
        $html .= '</div>';

        return $html;
    }
}
