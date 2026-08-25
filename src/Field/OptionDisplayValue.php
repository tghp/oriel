<?php

namespace Oriel\Field;

/**
 * displayValue() for the field types that store an option key.
 *
 * Select and radio both store the key and keep the human label in the field's
 * `options` map, so they read a stored value back identically (ADR-0010).
 */
trait OptionDisplayValue
{
    /**
     * Resolve the stored option key to its label.
     *
     * Falls back to the key when it is no longer in `options`: a submission
     * outlives the definition it was made against, and a stored value must
     * never disappear just because its option was renamed away.
     *
     * {@inheritdoc}
     */
    public function displayValue(array $field, $value): string
    {
        // Option keys are array keys, so PHP has already coerced numeric ones
        // to int while meta hands the value back as a string.
        foreach ($field['options'] ?? [] as $optionKey => $optionLabel) {
            if ((string) $optionKey === (string) $value) {
                return (string) $optionLabel;
            }
        }

        return (string) $value;
    }
}
