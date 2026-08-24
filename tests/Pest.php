<?php

require_once __DIR__ . '/wp-stubs.php';
require_once __DIR__ . '/Doubles/ErrorStateSpy.php';

pest()->beforeEach(function () {
    wp_stubs_reset();
    $_SERVER = [];
    $_GET = [];
    $_COOKIE = [];
})->in('Unit');
