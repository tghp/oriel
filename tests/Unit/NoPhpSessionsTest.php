<?php

/**
 * Oriel must never open a PHP session: session cookies get stripped by caching
 * layers (so state keyed by them is lost), and an open session serializes a
 * visitor's concurrent requests. Error state uses its own cookie instead —
 * see Oriel\ErrorState and docs/security.md.
 */
it('never touches PHP sessions anywhere in src/', function () {
    $srcDir = dirname(__DIR__, 2) . '/src';

    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($srcDir));
    $offenders = [];

    foreach ($files as $file) {
        if ($file->getExtension() !== 'php') {
            continue;
        }

        $contents = file_get_contents($file->getPathname());

        foreach (['session_start', 'session_id', '$_SESSION'] as $needle) {
            if (str_contains($contents, $needle)) {
                $offenders[] = basename($file->getPathname()) . ': ' . $needle;
            }
        }
    }

    expect($offenders)->toBe([]);
});
