<?php

use Oriel\Compat\TghpmbCompat;

/**
 * Class names under tghpmb compat. Every callback *appends* its Meta Box
 * tokens to the value it was handed, so compat output is a superset of Oriel's
 * own classes — see docs/compat-mode.md and ADR-0008 for why.
 */
const CLASS_COMPAT_FORMS = [
    'contact' => ['options' => ['compat' => 'tghpmb']],
];

beforeEach(function () {
    $this->compat = new TghpmbCompat(CLASS_COMPAT_FORMS);
});

describe('form-level classes', function () {
    it('appends the tghpform tokens to the wrapper class', function () {
        expect($this->compat->filterWrapperClass('oriel-form oriel-form--contact', 'contact', []))
            ->toBe('oriel-form oriel-form--contact tghpform tghpform--contact');
    });

    it('keeps a developer-supplied wrapper class', function () {
        expect($this->compat->filterWrapperClass('oriel-form oriel-form--contact contact-block', 'contact', []))
            ->toBe('oriel-form oriel-form--contact contact-block tghpform tghpform--contact');
    });

    it('leaves the wrapper without an id', function () {
        expect($this->compat->filterWrapperId('oriel-contact', 'contact', []))->toBe('');
    });

    it('appends the Meta Box form classes to the form element', function () {
        expect($this->compat->filterFormElementClass('oriel-form__form', 'contact', []))
            ->toBe('oriel-form__form rwmb-form mbfs-form');
    });

    it('appends the Meta Box fields-wrapper classes', function () {
        expect($this->compat->filterFieldsWrapperClass('oriel-form__fields', 'contact', []))
            ->toBe('oriel-form__fields rwmb-form-fields form');
    });

    it('appends has-value to both has-value slots', function () {
        expect($this->compat->filterHasValueClasses([
            'input' => 'oriel-has-value',
            'field' => 'oriel-field--has-value',
        ], 'contact', []))->toBe([
            'input' => 'oriel-has-value has-value',
            'field' => 'oriel-field--has-value has-value',
        ]);
    });
});

describe('field-level classes', function () {
    it('appends the Meta Box field-wrapper classes', function () {
        $field = ['id' => 'email', 'type' => 'email'];

        expect($this->compat->filterFieldWrapperClass(
            'oriel-field oriel-field--email oriel-field--oriel_email',
            $field,
            'contact'
        ))->toBe(
            'oriel-field oriel-field--email oriel-field--oriel_email'
            . ' rwmb-field rwmb-email-wrapper field-email'
        );
    });

    it('adds the bare required token for a required field', function () {
        $field = ['id' => 'email', 'type' => 'email', 'required' => true];

        expect($this->compat->filterFieldWrapperClass('oriel-field', $field, 'contact'))
            ->toBe('oriel-field rwmb-field rwmb-email-wrapper field-email required');
    });

    it('aliases the captcha type to Meta Box\'s recaptcha naming', function () {
        $field = ['id' => 'captcha', 'type' => 'captcha'];

        expect($this->compat->filterFieldWrapperClass('oriel-field', $field, 'contact'))
            ->toBe('oriel-field rwmb-field rwmb-recaptcha-wrapper field-captcha');
        expect($this->compat->filterInputClass('', $field, 'contact'))->toBe('rwmb-recaptcha');
    });

    it('appends rwmb-label to the label wrapper', function () {
        expect($this->compat->filterLabelWrapperClass('oriel-field__label-wrapper', [], 'contact'))
            ->toBe('oriel-field__label-wrapper rwmb-label');
    });

    it('appends rwmb-required to the required marker', function () {
        expect($this->compat->filterRequiredClass('oriel-field__required', [], 'contact'))
            ->toBe('oriel-field__required rwmb-required');
    });

    it('appends rwmb-input to the input wrapper', function () {
        expect($this->compat->filterInputWrapperClass('oriel-field__input', [], 'contact'))
            ->toBe('oriel-field__input rwmb-input');
    });

    /**
     * Oriel gives the input element no class of its own, so appending to the
     * empty default must not leave a leading space.
     */
    it('appends the type class to the input\'s empty default', function () {
        expect($this->compat->filterInputClass('', ['id' => 'email', 'type' => 'email'], 'contact'))
            ->toBe('rwmb-email');
    });
});

describe('submit classes', function () {
    it('appends the Meta Box submit-wrapper classes', function () {
        expect($this->compat->filterSubmitClass('oriel-form__submit', 'contact', []))
            ->toBe('oriel-form__submit rwmb-field rwmb-button-wrapper rwmb-form-submit');
    });

    it('appends rwmb-input to the submit inner wrapper', function () {
        expect($this->compat->filterSubmitInnerClass('oriel-form__submit-input', 'contact', []))
            ->toBe('oriel-form__submit-input rwmb-input');
    });
});

describe('non-compat forms', function () {
    it('passes every form-level class through untouched', function () {
        expect($this->compat->filterWrapperClass('oriel-form', 'newsletter', []))->toBe('oriel-form');
        expect($this->compat->filterWrapperId('oriel-newsletter', 'newsletter', []))->toBe('oriel-newsletter');
        expect($this->compat->filterFormElementClass('oriel-form__form', 'newsletter', []))->toBe('oriel-form__form');
        expect($this->compat->filterFieldsWrapperClass('oriel-form__fields', 'newsletter', []))->toBe('oriel-form__fields');
        expect($this->compat->filterSubmitClass('oriel-form__submit', 'newsletter', []))->toBe('oriel-form__submit');
        expect($this->compat->filterSubmitInnerClass('oriel-form__submit-input', 'newsletter', []))->toBe('oriel-form__submit-input');
        expect($this->compat->filterHasValueClasses(['input' => 'a', 'field' => 'b'], 'newsletter', []))
            ->toBe(['input' => 'a', 'field' => 'b']);
    });

    it('passes every field-level class through untouched', function () {
        $field = ['id' => 'email', 'type' => 'email', 'required' => true];

        expect($this->compat->filterFieldWrapperClass('oriel-field', $field, 'newsletter'))->toBe('oriel-field');
        expect($this->compat->filterLabelWrapperClass('oriel-field__label-wrapper', $field, 'newsletter'))->toBe('oriel-field__label-wrapper');
        expect($this->compat->filterRequiredClass('oriel-field__required', $field, 'newsletter'))->toBe('oriel-field__required');
        expect($this->compat->filterInputWrapperClass('oriel-field__input', $field, 'newsletter'))->toBe('oriel-field__input');
        expect($this->compat->filterInputClass('', $field, 'newsletter'))->toBe('');
    });
});
