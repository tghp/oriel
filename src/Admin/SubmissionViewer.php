<?php

namespace Oriel\Admin;

use Oriel\Field\FieldInterface;
use Oriel\Plugin;
use Oriel\PostType;

/**
 * Read-only display of a submission post's field values on its edit screen.
 *
 * Rows pair stored `_oriel_` meta with the form definition resolved from the
 * post's taxonomy term. The submission may well have outlived that definition
 * — fields get renamed or removed, forms get unregistered — so nothing stored
 * is ever dropped: meta matching no field moves to a second, unrecognized
 * group instead of vanishing.
 *
 * Field types hand back plain text (ADR-0010), which makes this class the
 * single place submission values are escaped. No extension can bypass it.
 */
class SubmissionViewer
{
    const META_BOX_ID = 'oriel_submission_data';

    const STYLE_HANDLE = 'oriel-admin';

    /**
     * Meta keys that share the field prefix but are control flags, not data.
     * Unprefixed; any future flag belongs here so the viewer never shows it.
     */
    const CONTROL_META = [PostType::META_DO_NOT_DELETE];

    /**
     * Hook the viewer into the admin. Called from Plugin::onInit.
     */
    public function register(): void
    {
        wp_register_style(
            self::STYLE_HANDLE,
            ORIEL_PLUGIN_URL . 'assets/admin.css',
            [],
            ORIEL_VERSION
        );

        add_action('add_meta_boxes', [$this, 'addMetaBox']);
        add_action('admin_enqueue_scripts', [$this, 'enqueueStyle']);
    }

    /**
     * Register the meta box on the submission edit screen.
     */
    public function addMetaBox(): void
    {
        add_meta_box(
            self::META_BOX_ID,
            'Submission Data',
            [$this, 'render'],
            PostType::POST_TYPE,
            'normal',
            'high'
        );
    }

    /**
     * Enqueue the admin stylesheet, and only where the viewer renders.
     */
    public function enqueueStyle(): void
    {
        $screen = get_current_screen();

        if (! $screen || $screen->post_type !== PostType::POST_TYPE) {
            return;
        }

        wp_enqueue_style(self::STYLE_HANDLE);
    }

    /**
     * Render the meta box.
     *
     * @param \WP_Post $post The submission being viewed.
     */
    public function render(\WP_Post $post): void
    {
        $meta = $this->readMeta($post->ID);

        // Nothing of ours stored at all — the Add New screen, or a record whose
        // meta was cleared. One line reads better than a table of empty rows.
        // Note this is about meta being absent, not blank: a submission that
        // stored empty values still gets its rows, each saying so.
        if (empty($meta)) {
            echo '<p class="oriel-submission__empty">No submission data</p>';

            return;
        }

        $groups = $this->buildRows($meta, $this->resolveFields($post->ID), $post->ID);

        if (! empty($groups['fields'])) {
            echo $this->renderTable($groups['fields']);
        }

        if (! empty($groups['unrecognized'])) {
            echo '<h4 class="oriel-submission__heading">Unrecognized data</h4>';
            echo '<p class="description">Stored values with no matching field in '
                . 'this form&#8217;s current definition.</p>';
            echo $this->renderTable($groups['unrecognized']);
        }
    }

    /**
     * Assemble the viewer's rows from stored meta and the form's fields.
     *
     * Public because it is the class's testable seam: every row rule lives
     * here, and it needs neither a post nor a screen to exercise.
     *
     * @param array<string, mixed>   $meta   Oriel meta, prefixed keys.
     * @param array<int, array>|null $fields The form's fields, or null when the
     *                                      form is no longer registered.
     * @param int                    $postId The submission being rendered.
     * @return array{fields: array<int, array>, unrecognized: array<int, array>}
     *         Rows as `['label' => string, 'key' => ?string, 'value' => ?string]`,
     *         where a null value means nothing was stored.
     */
    public function buildRows(array $meta, ?array $fields, int $postId): array
    {
        $meta = $this->withoutControlMeta($meta);
        $plugin = Plugin::instance();
        $rows = [];

        foreach ($fields ?? [] as $field) {
            $id = $field['id'] ?? '';

            if ($id === '') {
                continue;
            }

            $instance = $plugin->getFieldInstance($field['type'] ?? 'text');

            // Transient fields (the captcha) are never stored, so there is
            // nothing to show and no label worth a row.
            if ($instance && $instance->isTransient()) {
                continue;
            }

            $key = ORIEL_META_PREFIX . $id;
            $value = $meta[$key] ?? null;

            // Claimed by this field — whatever is left over is unrecognized.
            unset($meta[$key]);

            $rows[] = [
                'label' => $field['name'] ?? $id,
                'key'   => $id,
                'value' => $this->rowValue($value, $instance, $field, $postId),
            ];
        }

        ksort($meta);

        $unrecognized = [];

        foreach ($meta as $key => $value) {
            $unrecognized[] = [
                'label' => $key,
                'key'   => null,
                'value' => $this->rowValue($value, null, [], $postId),
            ];
        }

        return ['fields' => $rows, 'unrecognized' => $unrecognized];
    }

    /**
     * A row's display value, or null when nothing was stored.
     *
     * Blankness is tested on the stored value before any field type sees it:
     * only '' and null mean "nothing here". 0 is a real value — an unchecked
     * checkbox — so empty() would swallow it.
     *
     * @param mixed               $value    The stored value.
     * @param FieldInterface|null $instance The owning field type, if any.
     * @param array               $field    The field configuration, `[]` when
     *                                      no field owns this meta.
     */
    private function rowValue($value, ?FieldInterface $instance, array $field, int $postId): ?string
    {
        if ($value === '' || $value === null) {
            return null;
        }

        // No instance means meta no field claims, or a field whose type is no
        // longer registered: nothing to ask, so show it as stored.
        $display = $instance
            ? $instance->displayValue($field, $value)
            : (string) $value;

        return (string) apply_filters('oriel_admin_display_value', $display, $field, $postId);
    }

    /**
     * The post's displayable Oriel meta, prefix intact and single values
     * unwrapped.
     *
     * @return array<string, mixed>
     */
    private function readMeta(int $postId): array
    {
        $meta = [];

        foreach (get_post_meta($postId) as $key => $values) {
            if (strpos($key, ORIEL_META_PREFIX) !== 0) {
                continue;
            }

            $meta[$key] = is_array($values) ? ($values[0] ?? '') : $values;
        }

        return $this->withoutControlMeta($meta);
    }

    /**
     * Drop the control flags, so nothing downstream can mistake one for data.
     *
     * @param array<string, mixed> $meta
     * @return array<string, mixed>
     */
    private function withoutControlMeta(array $meta): array
    {
        foreach (self::CONTROL_META as $flag) {
            unset($meta[ORIEL_META_PREFIX . $flag]);
        }

        return $meta;
    }

    /**
     * The fields of the form this submission was made against, or null when
     * the form is no longer registered (or the post was never tagged).
     *
     * @return array<int, array>|null
     */
    private function resolveFields(int $postId): ?array
    {
        // Term names, not slugs: CreatePostStep passes the form ID as the name,
        // and sanitizing it into a slug can lose the registry key's case.
        $terms = wp_get_object_terms($postId, PostType::TAXONOMY, ['fields' => 'names']);

        if (is_wp_error($terms) || empty($terms)) {
            return null;
        }

        $registry = Plugin::instance()->getRegistry();
        $form = $registry ? $registry->get((string) $terms[0]) : null;

        return $form['fields'] ?? null;
    }

    /**
     * Render one group of rows. Core's form-table gives us wp-admin's own
     * label/value layout for free; `description` is already small and muted.
     *
     * @param array<int, array> $rows
     */
    private function renderTable(array $rows): string
    {
        $html = '<table class="form-table oriel-submission" role="presentation"><tbody>';

        foreach ($rows as $row) {
            $html .= '<tr>';
            $html .= '<th scope="row">' . esc_html($row['label']);

            if ($row['key'] !== null) {
                $html .= ' <span class="description">' . esc_html($row['key']) . '</span>';
            }

            $html .= '</th><td class="oriel-submission__value">';
            $html .= $row['value'] === null
                ? '<span class="description">No field data</span>'
                : esc_html($row['value']);
            $html .= '</td></tr>';
        }

        return $html . '</tbody></table>';
    }
}
