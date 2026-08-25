<?php

use Oriel\Admin\SubmissionViewer;

/**
 * Row assembly for the submission viewer.
 *
 * The viewer pairs stored meta with the form's current definition, which the
 * submission may well have outlived: fields get renamed, removed, or the form
 * unregistered entirely. Nothing stored is ever dropped — meta that matches no
 * field moves to the unrecognized group instead of vanishing.
 */

const VIEWER_POST_ID = 123;

/** The kitchen-sink shape: one field per interesting display behavior. */
function viewerFields(): array
{
    return [
        ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
        ['id' => 'message', 'name' => 'Message', 'type' => 'textarea'],
        ['id' => 'agree', 'name' => 'Agree', 'type' => 'checkbox'],
        [
            'id'      => 'topic',
            'name'    => 'Topic',
            'type'    => 'select',
            'options' => ['general' => 'General', 'support' => 'Support'],
        ],
    ];
}

/** Meta as CreatePostStep writes it: prefixed keys, WordPress' string values. */
function viewerMeta(array $values): array
{
    $meta = [];

    foreach ($values as $key => $value) {
        $meta[ORIEL_META_PREFIX . $key] = $value;
    }

    return $meta;
}

/** The two row groups the viewer builds for one post. */
function viewerRows(array $meta, ?array $fields): array
{
    return (new SubmissionViewer())->buildRows($meta, $fields, VIEWER_POST_ID);
}

describe('known fields', function () {
    it('renders one row per field in definition order, whatever order meta is in', function () {
        $rows = viewerRows(
            viewerMeta(['topic' => 'support', 'name' => 'Ada', 'agree' => '1', 'message' => 'Hi']),
            viewerFields()
        )['fields'];

        expect(array_column($rows, 'label'))->toBe(['Name', 'Message', 'Agree', 'Topic']);
    });

    it('carries the field ID alongside the label', function () {
        $rows = viewerRows(viewerMeta(['name' => 'Ada']), viewerFields())['fields'];

        expect($rows[0]['key'])->toBe('name');
    });

    it('renders values through the field type, not raw meta', function () {
        $rows = viewerRows(
            viewerMeta(['name' => 'Ada', 'message' => 'Hi', 'agree' => '1', 'topic' => 'support']),
            viewerFields()
        )['fields'];

        expect(array_column($rows, 'value'))->toBe(['Ada', 'Hi', 'Yes', 'Support']);
    });

    it('falls back to the field ID when the field has no label', function () {
        $rows = viewerRows(viewerMeta(['ref' => 'X1']), [['id' => 'ref', 'type' => 'text']])['fields'];

        expect($rows[0]['label'])->toBe('ref');
    });

    it('skips transient fields, which are never stored', function () {
        $rows = viewerRows(viewerMeta(['name' => 'Ada']), [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
            ['id' => 'captcha', 'type' => 'captcha'],
        ])['fields'];

        expect(array_column($rows, 'key'))->toBe(['name']);
    });

    it('defaults an unspecified type to text rather than dropping the row', function () {
        $rows = viewerRows(viewerMeta(['name' => 'Ada']), [['id' => 'name', 'name' => 'Name']])['fields'];

        expect($rows[0]['value'])->toBe('Ada');
    });
});

describe('blank values', function () {
    it('marks an empty string as having no value', function () {
        $rows = viewerRows(viewerMeta(['name' => '']), viewerFields())['fields'];

        expect($rows[0]['value'])->toBeNull();
    });

    it('marks a field with no meta at all as having no value', function () {
        // The field was added to the form after this submission was made.
        $rows = viewerRows([], viewerFields())['fields'];

        expect(array_column($rows, 'value'))->toBe([null, null, null, null]);
    });

    it('treats a stored 0 as a real value — an unchecked checkbox is data', function () {
        $rows = viewerRows(viewerMeta(['agree' => '0']), viewerFields())['fields'];

        expect($rows[2]['value'])->toBe('No');
    });

    it('treats the string "0" as a real value for any type', function () {
        $rows = viewerRows(viewerMeta(['name' => '0']), viewerFields())['fields'];

        expect($rows[0]['value'])->toBe('0');
    });
});

describe('unrecognized meta', function () {
    it('groups meta that matches no field, keeping its raw key as the label', function () {
        $groups = viewerRows(viewerMeta(['name' => 'Ada', 'renamed_field' => 'kept']), viewerFields());

        expect($groups['unrecognized'])->toBe([
            ['label' => '_oriel_renamed_field', 'key' => null, 'value' => 'kept'],
        ]);
    });

    it('sorts the group alphabetically', function () {
        $groups = viewerRows(viewerMeta(['zebra' => 'z', 'alpha' => 'a', 'mid' => 'm']), viewerFields());

        expect(array_column($groups['unrecognized'], 'label'))
            ->toBe(['_oriel_alpha', '_oriel_mid', '_oriel_zebra']);
    });

    it('puts everything in the group when the form is no longer registered', function () {
        $groups = viewerRows(viewerMeta(['name' => 'Ada', 'topic' => 'support']), null);

        expect($groups['fields'])->toBe([]);
        expect(array_column($groups['unrecognized'], 'label'))
            ->toBe(['_oriel_name', '_oriel_topic']);
    });

    it('shows unrecognized values raw — there is no field type to ask', function () {
        $groups = viewerRows(viewerMeta(['topic' => 'support']), null);

        expect($groups['unrecognized'][0]['value'])->toBe('support');
    });

    it('marks a blank unrecognized value as having no value', function () {
        $groups = viewerRows(viewerMeta(['stale' => '']), viewerFields());

        expect($groups['unrecognized'][0]['value'])->toBeNull();
    });
});

describe('control meta', function () {
    it('never shows _oriel_do_not_delete', function () {
        // A flag CleanupStep reads, sharing the field prefix but not data.
        $groups = viewerRows(viewerMeta(['name' => 'Ada', 'do_not_delete' => '1']), viewerFields());

        expect(array_column($groups['unrecognized'], 'label'))->toBe([]);
    });

    it('never shows a control flag even when the form is unregistered', function () {
        $groups = viewerRows(viewerMeta(['do_not_delete' => '1']), null);

        expect($groups['unrecognized'])->toBe([]);
    });
});

describe('the oriel_admin_display_value filter', function () {
    it('filters a rendered value, receiving the field and the post ID', function () {
        $seen = [];

        add_filter('oriel_admin_display_value', function ($value, $field, $postId) use (&$seen) {
            $seen[] = [$field['id'] ?? null, $postId];

            return strtoupper($value);
        });

        $rows = viewerRows(viewerMeta(['name' => 'Ada']), [['id' => 'name', 'name' => 'Name', 'type' => 'text']])['fields'];

        expect($rows[0]['value'])->toBe('ADA');
        expect($seen)->toBe([['name', VIEWER_POST_ID]]);
    });

    it('passes an empty field array for unrecognized meta', function () {
        $seen = null;

        add_filter('oriel_admin_display_value', function ($value, $field, $postId) use (&$seen) {
            $seen = $field;

            return $value;
        });

        viewerRows(viewerMeta(['stale' => 'x']), null);

        expect($seen)->toBe([]);
    });

    it('is not consulted for a blank value — "no data" is not a value to format', function () {
        add_filter('oriel_admin_display_value', fn ($value) => 'filtered');

        $rows = viewerRows(viewerMeta(['name' => '']), viewerFields())['fields'];

        expect($rows[0]['value'])->toBeNull();
    });
});
