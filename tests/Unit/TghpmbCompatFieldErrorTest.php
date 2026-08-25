<?php

use Oriel\Compat\TghpmbCompat;

/**
 * Per-field inline error markup under tghpmb compat. jQuery-validation marked
 * two elements on a failed field — the control and the `<p>` carrying the
 * message, both `rwmb-error` — and id'd the message `{prefix}{fieldId}-error`
 * for `aria-describedby` to point at. The field wrapper it left alone.
 */
const FIELD_ERROR_COMPAT_FORMS = [
    'contact' => ['options' => ['compat' => 'tghpmb', 'compat_prefix' => '_tghpcontact_']],
];

const FIELD_ERROR_DEFAULTS = [
    'field'   => 'oriel-field--has-error',
    'control' => 'oriel-field__control--has-error',
    'error'   => '',
];

beforeEach(function () {
    $this->compat = new TghpmbCompat(FIELD_ERROR_COMPAT_FORMS);
});

describe('error element id', function () {
    it('rewrites the id to the compat-prefixed form', function () {
        expect($this->compat->filterErrorId('oriel_email-error', ['id' => 'email'], 'contact'))
            ->toBe('_tghpcontact_email-error');
    });

    it('falls back to the derived prefix when none is configured', function () {
        $compat = new TghpmbCompat(['contact' => ['options' => ['compat' => 'tghpmb']]]);

        expect($compat->filterErrorId('oriel_email-error', ['id' => 'email'], 'contact'))
            ->toBe('_tghpcontact_email-error');
    });

    it('leaves a non-compat form alone', function () {
        expect($this->compat->filterErrorId('oriel_email-error', ['id' => 'email'], 'newsletter'))
            ->toBe('oriel_email-error');
    });
});

describe('error state classes', function () {
    it('appends rwmb-error to the control and the error element', function () {
        expect($this->compat->filterFieldErrorClasses(FIELD_ERROR_DEFAULTS, 'contact', []))
            ->toBe([
                'field'   => 'oriel-field--has-error',
                'control' => 'oriel-field__control--has-error rwmb-error',
                'error'   => 'rwmb-error',
            ]);
    });

    it('leaves a non-compat form alone', function () {
        expect($this->compat->filterFieldErrorClasses(FIELD_ERROR_DEFAULTS, 'newsletter', []))
            ->toBe(FIELD_ERROR_DEFAULTS);
    });
});

describe('control classes', function () {
    /**
     * The input class filter's default is now the control class, so the compat
     * token lands after it — and the error tokens are appended after both, by
     * the field type, so a failed control reads
     * `oriel-field__control rwmb-email oriel-field__control--has-error rwmb-error`.
     */
    it('appends the type class after the control class', function () {
        expect($this->compat->filterInputClass(
            'oriel-field__control',
            ['id' => 'email', 'type' => 'email'],
            'contact'
        ))->toBe('oriel-field__control rwmb-email');
    });

    it('names radio and checkbox controls by their own type', function () {
        expect($this->compat->filterInputClass(
            'oriel-field__control',
            ['id' => 'contact_method', 'type' => 'radio'],
            'contact'
        ))->toBe('oriel-field__control rwmb-radio');

        expect($this->compat->filterInputClass(
            'oriel-field__control',
            ['id' => 'agree', 'type' => 'checkbox'],
            'contact'
        ))->toBe('oriel-field__control rwmb-checkbox');
    });

    /**
     * The captcha's widget div and the hidden field's input route through this
     * filter without being controls, so they arrive with an empty class and
     * must not gain a leading space.
     */
    it('appends to the empty default of an element that is not a control', function () {
        expect($this->compat->filterInputClass('', ['id' => 'captcha', 'type' => 'captcha'], 'contact'))
            ->toBe('rwmb-recaptcha');
        expect($this->compat->filterInputClass('', ['id' => 'source', 'type' => 'hidden'], 'contact'))
            ->toBe('rwmb-hidden');
    });
});
