<?php

namespace Oriel\Field;

class CheckboxField extends AbstractField
{
    protected function getType(): string
    {
        return 'checkbox';
    }

    /**
     * Custom render — checkbox uses a label-wrapped layout with desc inline.
     *
     * {@inheritdoc}
     */
    public function render(array $field, $value, string $formId): string
    {
        $id = $field['id'] ?? '';
        $extraClass = $field['class'] ?? '';

        $classes = 'oriel-field oriel-field--checkbox oriel-field--' . esc_attr($id);

        if ($extraClass) {
            $classes .= ' ' . esc_attr($extraClass);
        }

        $classes = apply_filters('oriel_field_wrapper_class', $classes, $field, $formId);
        $classes = $this->appendErrorClass($classes, 'field', $field, $formId);

        $inputWrapperClass = apply_filters('oriel_field_input_wrapper_class', 'oriel-field__input', $field, $formId);

        $html = '<div class="' . $classes . '" data-oriel-field="' . esc_attr($id) . '">';
        $html .= '<div class="' . $inputWrapperClass . '">';
        $html .= $this->renderInput($field, $value, $formId);
        $html .= $this->renderError($field, $formId);
        $html .= '</div>';
        $html .= '</div>';

        return $html;
    }

    protected function renderInput(array $field, $value, string $formId): string
    {
        $inputId = $this->getInputId($field, $formId);
        $inputName = $this->getInputName($field, $formId);
        $checked = !empty($value) ? ' checked' : '';
        $desc = $field['desc'] ?? $field['name'] ?? '';

        $html = '<input type="hidden" name="' . esc_attr($inputName) . '" value="0" />';
        $html .= '<label for="' . esc_attr($inputId) . '">';
        $html .= '<input type="checkbox" id="' . esc_attr($inputId) . '" name="' . esc_attr($inputName) . '" value="1"' . $checked;

        // The checkbox itself is the control; the value="0" companion that
        // makes an unchecked box POST something is not, and stays classless.
        $html .= $this->renderControlAttributes($field, $formId);

        if (!empty($field['required'])) {
            $html .= ' required="required"';
        }

        $html .= ' />';
        $html .= ' ' . esc_html($desc);
        $html .= '</label>';

        return $html;
    }

    /**
     * {@inheritdoc}
     */
    public function sanitize(array $field, $value)
    {
        return $value ? 1 : 0;
    }

    /**
     * Reads the int sanitize() returns and the "1"/"0" strings meta hands back
     * alike, since "0" is falsy in PHP.
     *
     * {@inheritdoc}
     */
    public function displayValue(array $field, $value): string
    {
        return $value ? 'Yes' : 'No';
    }
}
