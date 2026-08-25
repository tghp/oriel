<?php

namespace Oriel\Compat;

class TghpmbCompat
{
    /**
     * @var array<string, array> Form configs keyed by form ID.
     */
    private $forms = [];

    /**
     * @param array<string, array> $forms Compat-enabled form configs keyed by ID.
     */
    public function __construct(array $forms)
    {
        $this->forms = $forms;
        $this->registerHooks();
    }

    private function isCompat(string $formId): bool
    {
        return isset($this->forms[$formId]);
    }

    /**
     * Map Oriel field types to their tghpmb/Meta Box equivalents for class names.
     */
    private function aliasType(string $type): string
    {
        if ($type === 'captcha') {
            return 'recaptcha';
        }

        return $type;
    }

    /**
     * Append compat tokens to the class list Oriel built, rather than
     * replacing it.
     *
     * Compat output is a *superset* of Oriel's own classes (ADR-0008). Oriel's
     * `oriel-*` classes are what the bundled JS and the e2e suite hook onto, so
     * dropping them would force every hook to be re-plumbed through data
     * attributes or duplicated per compat mode. For the consuming stylesheet
     * appending is CSS-equivalent to substituting — every Meta-Box-era selector
     * still matches — and it means developer-supplied `class` values survive
     * into compat output too.
     */
    private function append(string $class, string $compat): string
    {
        return trim($class . ' ' . $compat);
    }

    /**
     * Get the tghpmb field prefix for a form.
     * Falls back to '_tghp{formId}_' if not explicitly set.
     */
    private function getPrefix(string $formId): string
    {
        $config = $this->forms[$formId] ?? [];
        $prefix = $config['options']['compat_prefix'] ?? '';

        if ($prefix) {
            return $prefix;
        }

        return '_tghp' . esc_attr($formId) . '_';
    }

    private function registerHooks(): void
    {
        add_action('oriel_form_render', [$this, 'enqueueAssets']);

        // Form-level.
        add_filter('oriel_form_wrapper_class', [$this, 'filterWrapperClass'], 10, 3);
        add_filter('oriel_form_wrapper_id', [$this, 'filterWrapperId'], 10, 3);
        add_filter('oriel_form_element_class', [$this, 'filterFormElementClass'], 10, 3);
        add_filter('oriel_form_element_id', [$this, 'filterFormElementId'], 10, 3);
        add_filter('oriel_form_fields_wrapper_class', [$this, 'filterFieldsWrapperClass'], 10, 3);
        add_filter('oriel_form_fields_wrapper_attrs', [$this, 'filterFieldsWrapperAttrs'], 10, 3);
        add_filter('oriel_has_value_classes', [$this, 'filterHasValueClasses'], 10, 3);
        add_filter('oriel_form_message_class', [$this, 'filterMessageClass'], 10, 3);
        add_filter('oriel_form_message_attrs', [$this, 'filterMessageAttrs'], 10, 4);

        // Field-level.
        add_filter('oriel_field_wrapper_class', [$this, 'filterFieldWrapperClass'], 10, 3);
        add_filter('oriel_field_label_wrapper_class', [$this, 'filterLabelWrapperClass'], 10, 3);
        add_filter('oriel_field_label_wrapper_attrs', [$this, 'filterLabelWrapperAttrs'], 10, 3);
        // No oriel_field_label_class callback: Meta Box's <label> carried no
        // class of its own, so there is nothing to append and Oriel's own class
        // rides through untouched. The absence is the behavior, not a gap.
        add_filter('oriel_field_required_class', [$this, 'filterRequiredClass'], 10, 3);
        add_filter('oriel_field_input_wrapper_class', [$this, 'filterInputWrapperClass'], 10, 3);
        add_filter('oriel_field_input_class', [$this, 'filterInputClass'], 10, 3);
        add_filter('oriel_field_input_attrs', [$this, 'filterInputAttrs'], 10, 3);
        add_filter('oriel_field_error_id', [$this, 'filterErrorId'], 10, 3);
        add_filter('oriel_field_error_classes', [$this, 'filterFieldErrorClasses'], 10, 3);
        // No oriel_field_error_class callback: that filter names the error
        // element, which is present error or not, and Meta Box's markup had no
        // class there in the steady state. Its error *state* comes from
        // oriel_field_error_classes above.

        // Submit-level.
        add_filter('oriel_form_submit_class', [$this, 'filterSubmitClass'], 10, 3);
        add_filter('oriel_form_submit_inner_class', [$this, 'filterSubmitInnerClass'], 10, 3);
        add_filter('oriel_form_submit_button_attrs', [$this, 'filterSubmitButtonAttrs'], 10, 3);
    }

    /**
     * Enqueued at render time (not wp_enqueue_scripts) so the stylesheet
     * prints in the footer after the theme CSS, matching where Meta Box's
     * own late-enqueued styles land in the cascade.
     */
    public function enqueueAssets(string $formId): void
    {
        if (!$this->isCompat($formId)) {
            return;
        }

        wp_enqueue_style(
            'oriel-compat-tghpmb',
            ORIEL_PLUGIN_URL . 'assets/compat/tghpmb.css',
            [],
            ORIEL_VERSION
        );
    }

    // ── Form-level ──────────────────────────────────────────────────

    public function filterWrapperClass(string $class, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'tghpform tghpform--' . esc_attr($formId));
    }

    /**
     * The wrapper id goes, and stays gone: Meta Box emitted no id on this
     * element, and a stylesheet written against it could target `#oriel-{id}`
     * only by accident. Unlike a class, an id can't be appended to — so
     * anything that needs a handle here uses `data-oriel-form-wrapper`, which
     * the renderer always emits (oriel.js's scroll-on-load does exactly that).
     */
    public function filterWrapperId(string $id, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $id;
        }

        return '';
    }

    public function filterFormElementClass(string $class, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-form mbfs-form');
    }

    public function filterFormElementId(string $id, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $id;
        }

        return $formId;
    }

    public function filterFieldsWrapperClass(string $class, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-form-fields form');
    }

    public function filterFieldsWrapperAttrs(array $attrs, string $formId, array $config): array
    {
        if (!$this->isCompat($formId)) {
            return $attrs;
        }

        $attrs['id'] = 'form_' . esc_attr($formId);

        return $attrs;
    }

    /**
     * tghp-mb-contact used a bare `has-value` on both the input and the
     * .rwmb-field wrapper, and the theme's floating-label CSS still targets it.
     * Two tokens per slot once appended; oriel.js splits these on whitespace.
     */
    public function filterHasValueClasses(array $classes, string $formId, array $config): array
    {
        if (!$this->isCompat($formId)) {
            return $classes;
        }

        return [
            'input' => $this->append($classes['input'] ?? '', 'has-value'),
            'field' => $this->append($classes['field'] ?? '', 'has-value'),
        ];
    }

    /**
     * The form-level banner. `is-dismissible` is inert by design — in Meta
     * Box's frontend output nothing acted on it either, since the dismiss
     * button comes from wp-admin's JS, which never runs on the frontend. It is
     * carried for stylesheets that target it, not for behavior.
     */
    public function filterMessageClass(string $class, string $formId, string $type): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        $compat = $type === 'error'
            ? 'notice notice-error is-dismissible'
            : 'rwmb-confirmation';

        return $this->append($class, $compat);
    }

    /**
     * Meta Box gave only the validation banner an id; the confirmation had none.
     */
    public function filterMessageAttrs(array $attrs, string $formId, array $config, string $type): array
    {
        if (!$this->isCompat($formId) || $type !== 'error') {
            return $attrs;
        }

        $attrs['id'] = 'rwmb-validation-message';

        return $attrs;
    }

    // ── Field-level ─────────────────────────────────────────────────

    public function filterFieldWrapperClass(string $class, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        $type = $this->aliasType($field['type'] ?? 'text');
        $fieldId = $field['id'] ?? '';

        $compat = 'rwmb-field rwmb-' . esc_attr($type) . '-wrapper field-' . esc_attr($fieldId);

        if (!empty($field['required'])) {
            $compat .= ' required';
        }

        return $this->append($class, $compat);
    }

    public function filterLabelWrapperClass(string $class, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-label');
    }

    public function filterLabelWrapperAttrs(array $attrs, array $field, string $formId): array
    {
        if (!$this->isCompat($formId)) {
            return $attrs;
        }

        $fieldId = $field['id'] ?? '';
        $prefix = $this->getPrefix($formId);
        $attrs['id'] = $prefix . esc_attr($fieldId) . '-label';

        return $attrs;
    }

    public function filterRequiredClass(string $class, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-required');
    }

    public function filterInputWrapperClass(string $class, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-input');
    }

    public function filterInputClass(string $class, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        $type = $this->aliasType($field['type'] ?? 'text');

        return $this->append($class, 'rwmb-' . esc_attr($type));
    }

    public function filterInputAttrs(array $attrs, array $field, string $formId): array
    {
        if (!$this->isCompat($formId)) {
            return $attrs;
        }

        $fieldId = $field['id'] ?? '';
        $prefix = $this->getPrefix($formId);
        $attrs['aria-labelledby'] = $prefix . esc_attr($fieldId) . '-label';

        return $attrs;
    }

    /**
     * jQuery-validation id'd the message it injected
     * `{compat_prefix}{fieldId}-error` — the same prefixed form the label ids
     * already use — and pointed `aria-describedby` at it. An id can't be
     * appended to, so this one is rewritten rather than added to.
     */
    public function filterErrorId(string $id, array $field, string $formId): string
    {
        if (!$this->isCompat($formId)) {
            return $id;
        }

        $fieldId = $field['id'] ?? '';

        return $this->getPrefix($formId) . esc_attr($fieldId) . '-error';
    }

    /**
     * jQuery-validation marked two elements on a failed field: the control
     * itself and the `<p>` carrying the message, both with `rwmb-error`. It
     * put nothing on the field wrapper, so that slot keeps Oriel's token alone.
     */
    public function filterFieldErrorClasses(array $classes, string $formId, array $config): array
    {
        if (!$this->isCompat($formId)) {
            return $classes;
        }

        return [
            'field'   => $classes['field'] ?? '',
            'control' => $this->append($classes['control'] ?? '', 'rwmb-error'),
            'error'   => $this->append($classes['error'] ?? '', 'rwmb-error'),
        ];
    }

    // ── Submit-level ────────────────────────────────────────────────

    public function filterSubmitClass(string $class, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-field rwmb-button-wrapper rwmb-form-submit');
    }

    public function filterSubmitInnerClass(string $class, string $formId, array $config): string
    {
        if (!$this->isCompat($formId)) {
            return $class;
        }

        return $this->append($class, 'rwmb-input');
    }

    public function filterSubmitButtonAttrs(array $attrs, string $formId, array $config): array
    {
        if (!$this->isCompat($formId)) {
            return $attrs;
        }

        $attrs['name'] = 'rwmb_submit';
        $attrs['value'] = '1';

        return $attrs;
    }
}
