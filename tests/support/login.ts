import { expect, type Page } from '@playwright/test';
import { uniqueMarker } from './markers';
import { wpCli } from './wp';

/** The password every account these helpers create or log in with uses. */
export const PASSWORD = 'password';

/**
 * Create a throwaway account and return its login. Prefer this over logging in
 * as admin: concurrent logins to one account race on the session_tokens user
 * meta and can clobber each other's session, which renders forms anonymously —
 * without any nonce.
 *
 * Pass a `role` when the spec needs capabilities an author lacks — viewing
 * submissions needs `edit_pages`, since the CPT uses `capability_type => page`.
 */
export function createThrowawayUser(prefix: string, role = 'author'): string {
  const login = uniqueMarker(prefix).toLowerCase();

  wpCli([
    'user',
    'create',
    login,
    `${login}@example.test`,
    `--role=${role}`,
    `--user_pass=${PASSWORD}`,
  ]);

  return login;
}

/** Log in through wp-login.php and wait until wp-admin has loaded. */
export async function login(page: Page, user: string): Promise<void> {
  await page.goto('/wp-login.php');

  // Core's login screen calls wp_attempt_focus(), which focuses and *selects*
  // #user_login 200ms after load. A fill racing that select loses its text to
  // the next one — the username field ends up holding the password. Retry the
  // pair until both stick rather than waiting on core's script, which the login
  // screen only prints when it renders without an error.
  await expect(async () => {
    await page.fill('#user_login', user);
    await page.fill('#user_pass', PASSWORD);

    await expect(page.locator('#user_login')).toHaveValue(user);
    await expect(page.locator('#user_pass')).toHaveValue(PASSWORD);
  }).toPass({ timeout: 10_000 });

  await page.click('#wp-submit');
  await page.waitForURL(/wp-admin/);
}
