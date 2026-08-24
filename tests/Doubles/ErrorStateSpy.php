<?php

use Oriel\ErrorState;

/**
 * ErrorState with the setcookie() call replaced by a recorder.
 *
 * Unit tests have no HTTP response — under the CLI SAPI setcookie() is a
 * silent no-op — so the only way to assert on what would be sent is to
 * capture it here. Everything else (keys, transients, $_COOKIE reads) is the
 * real thing.
 */
class ErrorStateSpy extends ErrorState
{
    /**
     * @var array<int, array{value: string, options: array}> Cookie writes, in order.
     */
    public $cookieWrites = [];

    protected function writeCookie(string $value, array $options): void
    {
        $this->cookieWrites[] = ['value' => $value, 'options' => $options];
    }

    /**
     * The token minted by the last store() call, as read off the cookie write.
     */
    public function lastCookieValue(): ?string
    {
        $last = end($this->cookieWrites);

        return $last === false ? null : $last['value'];
    }
}
