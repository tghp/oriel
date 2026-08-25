<?php

use Oriel\Compat\TghpmbCompat;

/**
 * The form-level message banner under tghpmb compat. Appends like every other
 * class callback (see TghpmbCompatClassTest), but carries an id the others
 * don't — hence its own file.
 */
const BANNER_COMPAT_FORMS = [
    'contact' => ['options' => ['compat' => 'tghpmb']],
];

const BANNER_SUCCESS_CLASS = 'oriel-form__message oriel-form__message--success';
const BANNER_ERROR_CLASS = 'oriel-form__message oriel-form__message--error';

beforeEach(function () {
    $this->compat = new TghpmbCompat(BANNER_COMPAT_FORMS);
});

describe('message classes', function () {
    it('appends the Meta Box notice classes to the error banner', function () {
        expect($this->compat->filterMessageClass(BANNER_ERROR_CLASS, 'contact', 'error'))
            ->toBe(BANNER_ERROR_CLASS . ' notice notice-error is-dismissible');
    });

    it('appends rwmb-confirmation to the success banner', function () {
        expect($this->compat->filterMessageClass(BANNER_SUCCESS_CLASS, 'contact', 'success'))
            ->toBe(BANNER_SUCCESS_CLASS . ' rwmb-confirmation');
    });

    it('leaves a non-compat form alone', function () {
        expect($this->compat->filterMessageClass(BANNER_ERROR_CLASS, 'newsletter', 'error'))
            ->toBe(BANNER_ERROR_CLASS);
        expect($this->compat->filterMessageClass(BANNER_SUCCESS_CLASS, 'newsletter', 'success'))
            ->toBe(BANNER_SUCCESS_CLASS);
    });
});

describe('message attributes', function () {
    it('gives the error banner the id Meta Box validation CSS targets', function () {
        expect($this->compat->filterMessageAttrs([], 'contact', [], 'error'))
            ->toBe(['id' => 'rwmb-validation-message']);
    });

    it('leaves the success banner without an id', function () {
        expect($this->compat->filterMessageAttrs([], 'contact', [], 'success'))
            ->toBe([]);
    });

    it('leaves a non-compat form alone', function () {
        expect($this->compat->filterMessageAttrs([], 'newsletter', [], 'error'))
            ->toBe([]);
    });
});
