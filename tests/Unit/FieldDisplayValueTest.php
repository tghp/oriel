<?php

use Oriel\Field\CheckboxField;
use Oriel\Field\EmailField;
use Oriel\Field\RadioField;
use Oriel\Field\SelectField;
use Oriel\Field\TextareaField;
use Oriel\Field\TextField;

/**
 * displayValue() — the field type's own rendering of a stored value.
 *
 * Stored values are not display values (ADR-0010): a checkbox stores 1/0 and
 * select/radio store the option key, so the knowledge needed to read them back
 * has to live with the type that wrote them. Every return is plain text; the
 * submission viewer escapes it.
 */

describe('the default', function () {
    it('hands back a stored string unchanged', function () {
        expect((new TextField())->displayValue(['id' => 'name'], 'Ada Lovelace'))
            ->toBe('Ada Lovelace');
    });

    it('keeps markup as-is for the viewer to escape', function () {
        // Escaping here as well as in the viewer would double-encode; the
        // viewer is the single chokepoint.
        expect((new TextField())->displayValue(['id' => 'name'], '<b>Ada</b>'))
            ->toBe('<b>Ada</b>');
    });

    it('keeps a textarea\'s newlines — CSS renders them, not markup', function () {
        expect((new TextareaField())->displayValue(['id' => 'message'], "One\nTwo"))
            ->toBe("One\nTwo");
    });

    it('returns a string for non-string stored values', function () {
        expect((new EmailField())->displayValue(['id' => 'email'], 42))->toBe('42');
    });
});

describe('checkbox', function () {
    it('reads 1 as Yes and 0 as No', function () {
        $field = new CheckboxField();

        expect($field->displayValue(['id' => 'agree'], 1))->toBe('Yes');
        expect($field->displayValue(['id' => 'agree'], 0))->toBe('No');
    });

    it('reads the strings WordPress hands back from meta', function () {
        // update_post_meta stores the int, get_post_meta returns "1"/"0".
        $field = new CheckboxField();

        expect($field->displayValue(['id' => 'agree'], '1'))->toBe('Yes');
        expect($field->displayValue(['id' => 'agree'], '0'))->toBe('No');
    });
});

describe('select and radio', function () {
    $optionField = [
        'id'      => 'topic',
        'options' => ['general' => 'General', 'support' => 'Support'],
    ];

    it('shows the option label, not the stored key', function () use ($optionField) {
        expect((new SelectField())->displayValue($optionField, 'support'))->toBe('Support');
        expect((new RadioField())->displayValue($optionField, 'support'))->toBe('Support');
    });

    it('falls back to the stored key when the option is gone', function () use ($optionField) {
        // A submission outlives the definition it was made against.
        expect((new SelectField())->displayValue($optionField, 'retired'))->toBe('retired');
    });

    it('matches numeric option keys against the stored string', function () {
        // PHP turns '1' into an int array key; meta hands back the string.
        $field = ['id' => 'rating', 'options' => ['1' => 'Poor', '2' => 'Good']];

        expect((new SelectField())->displayValue($field, '2'))->toBe('Good');
    });

    it('falls back to the stored value when the field has no options', function () {
        expect((new RadioField())->displayValue(['id' => 'topic'], 'support'))->toBe('support');
    });
});
