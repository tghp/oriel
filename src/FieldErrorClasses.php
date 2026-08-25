<?php

namespace Oriel;

class FieldErrorClasses
{
    /**
     * The three elements a field in error marks, and Oriel's own token for
     * each. The error element carries no state token of its own — its
     * `oriel-field__error` class is there whether the field failed or not.
     */
    private const DEFAULTS = [
        'field'   => 'oriel-field--has-error',
        'control' => 'oriel-field__control--has-error',
        'error'   => '',
    ];

    /**
     * The class tokens a field carries while it holds an error.
     *
     * One filter, one place: both surfaces that apply these — the server
     * render and oriel.js, which receives them on the form's
     * data-oriel-field-errors attribute — read them from here, so a compat
     * mode maps them once and a JS-applied error is indistinguishable from a
     * rendered one. Each slot may hold several whitespace-separated tokens,
     * since a compat mode appends rather than substitutes (ADR-0008).
     *
     * The form configuration is looked up rather than passed in: a field type
     * is only ever handed its form's id, and the filter must see the same
     * `$config` whichever surface asked.
     *
     * @return array{field: string, control: string, error: string}
     */
    public static function forForm(string $formId): array
    {
        $registry = Plugin::instance()->getRegistry();
        $config = ($registry ? $registry->get($formId) : null) ?? [];

        $classes = apply_filters('oriel_field_error_classes', self::DEFAULTS, $formId, $config);

        return [
            'field'   => $classes['field'] ?? '',
            'control' => $classes['control'] ?? '',
            'error'   => $classes['error'] ?? '',
        ];
    }
}
