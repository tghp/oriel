<?php

namespace Oriel\Field;

interface FieldInterface
{
    /**
     * Render the field HTML.
     *
     * @param array  $field  Field configuration array.
     * @param mixed  $value  Current value.
     * @param string $formId Form identifier.
     * @return string
     */
    public function render(array $field, $value, string $formId): string;

    /**
     * Validate a submitted value.
     *
     * @param array $field Field configuration array.
     * @param mixed $value Submitted value.
     * @return string|null Null when valid, error message string otherwise.
     */
    public function validate(array $field, $value): ?string;

    /**
     * Sanitize a submitted value.
     *
     * @param array $field Field configuration array.
     * @param mixed $value Submitted value.
     * @return mixed
     */
    public function sanitize(array $field, $value);

    /**
     * Render a stored value for a human to read.
     *
     * A stored value is not a display value: a checkbox stores 1/0, select and
     * radio store the option key. The knowledge to read them back belongs to
     * the type that wrote them.
     *
     * Must return plain text, never markup — the submission viewer is the one
     * place values get escaped, so an implementation that returned HTML would
     * be stored XSS in wp-admin. See ADR-0010.
     *
     * @param array $field Field configuration array.
     * @param mixed $value Stored value.
     * @return string
     */
    public function displayValue(array $field, $value): string;

    /**
     * Whether this field is transient (should not be stored or validated).
     *
     * Transient fields exist only for rendering purposes (e.g. captcha widgets)
     * and are skipped by the validation and storage pipeline steps.
     *
     * @return bool
     */
    public function isTransient(): bool;
}
