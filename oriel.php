<?php
/**
 * Plugin Name: Oriel
 * Plugin URI:  https://tghp.co.uk
 * Description: A flexible WordPress forms plugin.
 * Version:     1.0.0
 * Author:      TGHP
 * Author URI:  https://tghp.co.uk
 * License:     GPL-2.0-or-later
 * Text Domain: oriel
 */

if (! defined('ABSPATH')) {
    exit;
}

define('ORIEL_VERSION', '1.0.0');
define('ORIEL_META_PREFIX', '_oriel_');
define('ORIEL_PLUGIN_DIR', plugin_dir_path(__FILE__));
define('ORIEL_PLUGIN_URL', plugin_dir_url(__FILE__));

// Installed via Composer as a dependency? The parent project's autoloader
// already maps Oriel\ and src/helpers.php, so defer to it. We only bootstrap
// our own vendor dir when running standalone (e.g. a zip drop-in).
if (! class_exists(\Oriel\Plugin::class)) {
    $orielAutoload = ORIEL_PLUGIN_DIR . 'vendor/autoload.php';

    if (! is_readable($orielAutoload)) {
        return;
    }

    require_once $orielAutoload;
}

\Oriel\Plugin::instance();
