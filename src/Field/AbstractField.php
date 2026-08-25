<?php

namespace Oriel\Field;

use Oriel\FieldErrorClasses;
use Oriel\Util;

abstract class AbstractField implements FieldInterface
{
    /**
     * Return the field type slug (e.g. "text", "email").
     */
    abstract protected function getType(): string;

    /**
     * Whether this type's input element is a control — something the visitor
     * types into or picks from. A control carries `oriel-field__control`, the
     * field's error-state token, and an `aria-describedby` pointing at the
     * error element. The hidden field's input and the captcha's widget div
     * route through the same class filter (so a compat mode's tokens still
     * land on them) but are none of those things.
     */
    protected function isControl(): bool
    {
        return true;
    }

    /**
     * Render the inner input element(s).
     *
     * @param array  $field  Field configuration array.
     * @param mixed  $value  Current value.
     * @param string $formId Form identifier.
     * @return string
     */
    abstract protected function renderInput(array $field, $value, string $formId): string;

    /**
     * {@inheritdoc}
     */
    public function render(array $field, $value, string $formId): string
    {
        $type = $this->getType();
        $id = $this->getInputId($field, $formId);
        $extraClass = $field['class'] ?? '';

        $classes = 'oriel-field oriel-field--' . esc_attr($type) . ' oriel-field--' . esc_attr($id);

        if ($extraClass) {
            $classes .= ' ' . esc_attr($extraClass);
        }

        $classes = apply_filters('oriel_field_wrapper_class', $classes, $field, $formId);
        $classes = $this->appendErrorClass($classes, 'field', $field, $formId);

        $inputWrapperClass = apply_filters('oriel_field_input_wrapper_class', 'oriel-field__input', $field, $formId);

        // data-oriel-field is oriel.js's handle on the wrapper — the class list
        // is a compat mode's to add to, this isn't.
        $html = '<div class="' . $classes . '" data-oriel-field="' . esc_attr($id) . '">';
        $html .= $this->renderLabel($field, $formId);
        $html .= '<div class="' . $inputWrapperClass . '">';
        $html .= $this->renderInput($field, $value, $formId);
        $html .= $this->renderError($field, $formId);
        $html .= '</div>';
        $html .= $this->renderDescription($field, $formId);
        $html .= '</div>';

        return $html;
    }

    /**
     * {@inheritdoc}
     */
    public function validate(array $field, $value): ?string
    {
        $required = !empty($field['required']);

        if ($required && $this->isEmpty($value)) {
            $name = $field['name'] ?? 'This field';

            return $name . ' is required.';
        }

        return null;
    }

    /**
     * {@inheritdoc}
     */
    public function sanitize(array $field, $value)
    {
        return sanitize_text_field($value);
    }

    /**
     * {@inheritdoc}
     */
    public function displayValue(array $field, $value): string
    {
        return (string) $value;
    }

    /**
     * {@inheritdoc}
     */
    public function isTransient(): bool
    {
        return false;
    }

    /**
     * Render the label element.
     */
    protected function renderLabel(array $field, string $formId): string
    {
        if (empty($field['name'])) {
            return '';
        }

        $html = '';

        $inputId = $this->getInputId($field, $formId);
        $required = !empty($field['required']);

        $useLabelWrapper = apply_filters('oriel_field_use_label_wrapper', true, $field, $formId);
        
        if ($useLabelWrapper) {
            $wrapperClasses = apply_filters('oriel_field_label_wrapper_class', 'oriel-field__label-wrapper', $field, $formId);
            $wrapperAttrs = apply_filters('oriel_field_label_wrapper_attrs', [], $field, $formId);
            $html .= '<div class="' . $wrapperClasses . '"';
            $html .= $this->renderExtraAttributes($wrapperAttrs);
            $html .= '>';
        }

        $labelClasses = apply_filters('oriel_field_label_class', 'oriel-field__label', $field, $formId);

        $labelId = $inputId . '-label';

        $html .= '<label for="' . esc_attr($inputId) . '" id="' . esc_attr($labelId) . '" class="' . $labelClasses . '">';
        $html .= esc_html($field['name']);

        if ($required) {
            $requiredSymbol = apply_filters('oriel_field_required_symbol', '*', $field, $formId);
            $requiredClass = apply_filters('oriel_field_required_class', 'oriel-field__required', $field, $formId);
            $html .= ' <span class="' . $requiredClass . '">' . $requiredSymbol . '</span>';
        }

        $html .= '</label>';

        if ($useLabelWrapper) {
            $html .= '</div>';
        }

        return $html;
    }

    /**
     * Render the description text below the input.
     */
    protected function renderDescription(array $field, string $formId): string
    {
        if (empty($field['desc'])) {
            return '';
        }

        $descClass = apply_filters('oriel_field_description_class', 'oriel-field__desc', $field, $formId);
        return '<p class="' . $descClass . '">' . esc_html($field['desc']) . '</p>';
    }

    /**
     * Render the field's inline error.
     *
     * A `<p>` and always present, empty on a clean render, positioned as the
     * last child of the input wrapper: Meta Box's jQuery-validation injected
     * its `p.rwmb-error` as the control's next sibling, and stylesheets
     * written against that adjacency need it (ADR-0008) — which also puts it
     * above the description, where a field has one. Its class names the
     * element; the error-state tokens are appended only while it holds a
     * message.
     */
    protected function renderError(array $field, string $formId): string
    {
        $errorClass = apply_filters('oriel_field_error_class', 'oriel-field__error', $field, $formId);
        $errorClass = $this->appendErrorClass($errorClass, 'error', $field, $formId);

        $html = '<p class="' . $errorClass . '"';
        $html .= ' id="' . esc_attr($this->getErrorId($field, $formId)) . '"';
        $html .= ' data-error-for="' . esc_attr($this->getInputId($field, $formId)) . '">';
        $html .= esc_html($field['error'] ?? '');
        $html .= '</p>';

        return $html;
    }

    /**
     * The class list for the element the visitor interacts with, error state
     * included.
     *
     * The state tokens go on *after* `oriel_field_input_class` has run, so a
     * compat mode's tokens sit next to the classes they qualify:
     * `oriel-field__control rwmb-email oriel-field__control--has-error
     * rwmb-error`.
     */
    protected function getControlClass(array $field, string $formId): string
    {
        $default = $this->isControl() ? 'oriel-field__control' : '';
        $class = apply_filters('oriel_field_input_class', $default, $field, $formId);

        if (!$this->isControl()) {
            return $class;
        }

        return $this->appendErrorClass($class, 'control', $field, $formId);
    }

    /**
     * The class and `aria-describedby` a control carries, as an attribute
     * string — for the types that hand-write their controls (radio, checkbox)
     * instead of going through buildAttributes().
     */
    protected function renderControlAttributes(array $field, string $formId): string
    {
        $html = '';
        $controlClass = $this->getControlClass($field, $formId);

        if ($controlClass) {
            $html .= ' class="' . $controlClass . '"';
        }

        $html .= ' aria-describedby="' . esc_attr($this->getErrorId($field, $formId)) . '"';

        return $html;
    }

    /**
     * Append the error-state tokens for one of the three elements a failed
     * field marks: its wrapper, its control(s), its error element.
     *
     * @param 'field'|'control'|'error' $slot Which of the three to look up.
     */
    protected function appendErrorClass(string $class, string $slot, array $field, string $formId): string
    {
        if (empty($field['error'])) {
            return $class;
        }

        $tokens = FieldErrorClasses::forForm($formId)[$slot];

        if (!$tokens) {
            return $class;
        }

        return trim($class . ' ' . $tokens);
    }

    /**
     * Build the error element's id attribute value — what the control's
     * `aria-describedby` points at.
     */
    protected function getErrorId(array $field, string $formId): string
    {
        $id = $this->getInputId($field, $formId) . '-error';

        return apply_filters('oriel_field_error_id', $id, $field, $formId);
    }

    /**
     * Build the input element's id attribute value.
     */
    protected function getInputId(array $field, string $formId): string
    {
        $fieldId = $field['id'];

        if (!$fieldId) {
            $fieldId = Util::slugify($field['name']);
        }

        if (!$fieldId) {
            $randomId = wp_rand(1000, 9999);
            $fieldId = 'oriel_' . $randomId;
        }

        $id = 'oriel_' . esc_attr($fieldId);

        return apply_filters('oriel_field_input_id', $id, $field, $formId);
    }

    /**
     * Build the input element's name attribute value.
     */
    protected function getInputName(array $field, string $formId): string
    {
        $fieldId = $field['id'];

        if (!$fieldId) {
            $fieldId = Util::slugify($field['name']);
        }

        $name = 'oriel[' . esc_attr($fieldId) . ']';

        return apply_filters('oriel_field_input_name', $name, $field, $formId);
    }

    /**
     * Check whether a value is considered empty.
     *
     * @param mixed $value
     * @return bool
     */
    protected function isEmpty($value): bool
    {
        if (is_null($value)) {
            return true;
        }

        if (is_string($value) && trim($value) === '') {
            return true;
        }

        if (is_array($value) && count($value) === 0) {
            return true;
        }

        return false;
    }

    /**
     * Build an HTML attributes string from a field configuration.
     *
     * Includes id, name, placeholder, required, and any extras from
     * the field's `attributes` array.
     */
    protected function buildAttributes(array $field, string $formId, array $extra = []): string
    {
        $attrs = array_merge([
            'id'   => $this->getInputId($field, $formId),
            'name' => $this->getInputName($field, $formId),
        ], $extra);

        if (!empty($field['placeholder'])) {
            $attrs['placeholder'] = $field['placeholder'];
        }

        if (!empty($field['required'])) {
            $attrs['required'] = 'required';
        }

        $controlClass = $this->getControlClass($field, $formId);

        if ($controlClass) {
            $attrs['class'] = $controlClass;
        }

        if ($this->isControl()) {
            $attrs['aria-describedby'] = $this->getErrorId($field, $formId);
        }

        // Merge any custom attributes from the field config.
        if (!empty($field['attributes']) && is_array($field['attributes'])) {
            $attrs = array_merge($attrs, $field['attributes']);
        }

        // Merge extra attributes from filter.
        $extraAttrs = apply_filters('oriel_field_input_attrs', [], $field, $formId);

        if (!empty($extraAttrs) && is_array($extraAttrs)) {
            $attrs = array_merge($attrs, $extraAttrs);
        }

        $parts = [];

        foreach ($attrs as $key => $attrValue) {
            if ($attrValue === true) {
                $parts[] = esc_attr($key);
            } else {
                $parts[] = esc_attr($key) . '="' . esc_attr($attrValue) . '"';
            }
        }

        return implode(' ', $parts);
    }

    /**
     * Render an associative array as HTML attributes string (with leading space).
     */
    protected function renderExtraAttributes(array $attrs): string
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
}
