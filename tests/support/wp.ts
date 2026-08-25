import { compose } from './compose';

/** Run a wp-cli command in the stack's run-only cli service. */
export function wpCli(args: string[]): string {
  return compose(['run', '--rm', '-T', 'cli', 'wp', ...args]);
}

/** Run a PHP snippet inside WordPress and return stdout. */
export function wpEval(code: string): string {
  return wpCli(['eval', code]);
}

/**
 * PHP that leaves `$posts` holding the newest oriel_submission matching a meta
 * key/value, or empty if none does.
 */
function newestSubmissionQuery(metaKey: string, metaValue: string): string {
  return `
    $posts = get_posts([
      'post_type'   => 'oriel_submission',
      'post_status' => 'any',
      'numberposts' => 1,
      'orderby'     => 'ID',
      'order'       => 'DESC',
      'meta_key'    => ${JSON.stringify(metaKey)},
      'meta_value'  => ${JSON.stringify(metaValue)},
    ]);
  `;
}

/**
 * Find the newest oriel_submission whose meta key/value matches, and return
 * all its meta (values unwrapped from single-element arrays). Returns null if
 * no submission matches — which delete_after_processing tests assert on.
 */
export function findSubmissionMeta(
  metaKey: string,
  metaValue: string,
): Record<string, string> | null {
  const php = `
    ${newestSubmissionQuery(metaKey, metaValue)}
    if (!$posts) { echo 'null'; return; }
    $meta = get_post_meta($posts[0]->ID);
    echo json_encode(array_map(fn ($v) => count($v) === 1 ? $v[0] : $v, $meta));
  `;

  const out = wpEval(php);
  return JSON.parse(out);
}

/**
 * The ID of the newest oriel_submission whose meta key/value matches, or null.
 * Specs that then drive wp-admin need the ID, not just the meta.
 */
export function findSubmissionId(
  metaKey: string,
  metaValue: string,
): number | null {
  const php = `
    ${newestSubmissionQuery(metaKey, metaValue)}
    echo $posts ? $posts[0]->ID : 'null';
  `;

  const out = wpEval(php);
  return out === 'null' ? null : Number(out);
}

export type SubmissionSeed = {
  /** Form ID to tag the submission with. */
  formId: string;
  title: string;
  /** Meta to write, keys given in full — prefix included. */
  meta: Record<string, string>;
};

/**
 * Create a submission post directly, bypassing the form pipeline.
 *
 * Some viewer states can't be reached by submitting a form: sanitization
 * strips the HTML an escaping test needs, and a renamed field or an
 * unregistered form only exists after the definition has moved on.
 *
 * The seed travels as base64 so neither the shell nor PHP's string
 * interpolation can touch values holding quotes, newlines or `$`.
 */
export function createSubmission(seed: SubmissionSeed): number {
  const payload = Buffer.from(JSON.stringify(seed)).toString('base64');

  const php = `
    $seed = json_decode(base64_decode('${payload}'), true);
    $id = wp_insert_post([
      'post_type'   => 'oriel_submission',
      'post_title'  => $seed['title'],
      'post_status' => 'publish',
    ]);
    foreach ($seed['meta'] as $key => $value) {
      update_post_meta($id, $key, $value);
    }
    wp_set_object_terms($id, [$seed['formId']], 'oriel_form');
    echo $id;
  `;

  return Number(wpEval(php));
}
