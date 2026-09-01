<?php
/**
 * Minimal WordPress function stubs for unit tests.
 *
 * Only what the units under test touch — extend as coverage grows.
 * Call wp_stubs_reset() between tests (wired up in Pest.php).
 */

$GLOBALS['__wp_filters'] = [];
$GLOBALS['__wp_transients'] = [];
$GLOBALS['__wp_current_user'] = 0;
$GLOBALS['__wp_nocache_calls'] = 0;
$GLOBALS['__wp_http_responses'] = [];
$GLOBALS['__wp_http_requests'] = [];

if (! defined('HOUR_IN_SECONDS')) {
    define('HOUR_IN_SECONDS', 3600);
}

// Normally defined by oriel.php, which units under test never load.
if (! defined('ORIEL_META_PREFIX')) {
    define('ORIEL_META_PREFIX', '_oriel_');
}

function wp_stubs_reset(): void
{
    $GLOBALS['__wp_filters'] = [];
    $GLOBALS['__wp_transients'] = [];
    $GLOBALS['__wp_current_user'] = 0;
    $GLOBALS['__wp_nocache_calls'] = 0;
    $GLOBALS['__wp_http_responses'] = [];
    $GLOBALS['__wp_http_requests'] = [];
}

/**
 * Queue a response for the next wp_remote_post() call. Pass an array shaped
 * like a WP HTTP response (['body' => '...']) or a WP_Error. With nothing
 * queued, wp_remote_post() returns a WP_Error.
 */
function wp_stubs_queue_http_response($response): void
{
    $GLOBALS['__wp_http_responses'][] = $response;
}

/**
 * Every request made through wp_remote_post(), as ['url' => ..., 'args' => ...].
 */
function wp_stubs_http_requests(): array
{
    return $GLOBALS['__wp_http_requests'];
}

/**
 * Everything currently in the transient store, for assertions.
 */
function wp_stubs_transients(): array
{
    return $GLOBALS['__wp_transients'];
}

/**
 * How many times the code under test asked for no-cache headers.
 */
function wp_stubs_nocache_calls(): int
{
    return $GLOBALS['__wp_nocache_calls'];
}

/**
 * Log a user in (any non-zero ID) or out (0) for the rest of the test.
 */
function wp_stubs_set_current_user(int $userId): void
{
    $GLOBALS['__wp_current_user'] = $userId;
}

if (! function_exists('add_filter')) {
    function add_filter(string $tag, callable $callback): void
    {
        $GLOBALS['__wp_filters'][$tag][] = $callback;
    }
}

if (! function_exists('add_action')) {
    /**
     * Actions are filters in WordPress; units under test only ever register
     * them (Plugin's constructor does), never fire them.
     */
    function add_action(string $tag, callable $callback): void
    {
        add_filter($tag, $callback);
    }
}

if (! function_exists('apply_filters')) {
    function apply_filters(string $tag, $value, ...$args)
    {
        foreach ($GLOBALS['__wp_filters'][$tag] ?? [] as $callback) {
            $value = $callback($value, ...$args);
        }

        return $value;
    }
}

if (! function_exists('get_transient')) {
    function get_transient(string $key)
    {
        return $GLOBALS['__wp_transients'][$key] ?? false;
    }
}

if (! function_exists('set_transient')) {
    function set_transient(string $key, $value, int $expiration = 0): bool
    {
        $GLOBALS['__wp_transients'][$key] = $value;

        return true;
    }
}

if (! function_exists('delete_transient')) {
    function delete_transient(string $key): bool
    {
        $existed = isset($GLOBALS['__wp_transients'][$key]);

        unset($GLOBALS['__wp_transients'][$key]);

        return $existed;
    }
}

if (! function_exists('is_user_logged_in')) {
    function is_user_logged_in(): bool
    {
        return $GLOBALS['__wp_current_user'] > 0;
    }
}

if (! function_exists('get_current_user_id')) {
    function get_current_user_id(): int
    {
        return $GLOBALS['__wp_current_user'];
    }
}

if (! function_exists('nocache_headers')) {
    function nocache_headers(): void
    {
        $GLOBALS['__wp_nocache_calls']++;
    }
}

if (! function_exists('esc_attr')) {
    function esc_attr(string $text): string
    {
        return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
    }
}

if (! function_exists('is_ssl')) {
    function is_ssl(): bool
    {
        return ! empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
    }
}

if (! class_exists('WP_Error')) {
    class WP_Error
    {
    }
}

if (! function_exists('is_wp_error')) {
    function is_wp_error($thing): bool
    {
        return $thing instanceof WP_Error;
    }
}

if (! function_exists('wp_remote_post')) {
    function wp_remote_post(string $url, array $args = [])
    {
        $GLOBALS['__wp_http_requests'][] = ['url' => $url, 'args' => $args];

        return array_shift($GLOBALS['__wp_http_responses']) ?? new WP_Error();
    }
}

if (! function_exists('wp_remote_retrieve_body')) {
    function wp_remote_retrieve_body($response): string
    {
        if (! is_array($response)) {
            return '';
        }

        return $response['body'] ?? '';
    }
}
