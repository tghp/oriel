import { expect, type Page } from '@playwright/test';

const HEADROOM_PX = 3000;

/**
 * Give a page room to scroll, for the specs that assert oriel.js scrolled back
 * to a form. The fixture pages hold nothing but the shortcode, so without this
 * the form sits within the first viewport and a "did it scroll" assertion has
 * nothing to measure.
 *
 * Injected as an init script so it survives the POST → redirect navigation the
 * scroll happens on. It waits for DOMContentLoaded because at document-start
 * there is no <head> to append to yet; that listener is registered before
 * oriel.js's, so the headroom is in place by the time it scrolls.
 */
export async function giveScrollHeadroom(page: Page) {
  await page.addInitScript((px) => {
    const inject = () => {
      const style = document.createElement('style');
      // !important so theme CSS, which loads later, can't reset it.
      style.textContent = `body { padding-top: ${px}px !important; }`;
      document.head.appendChild(style);
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', inject);
    } else {
      inject();
    }
  }, HEADROOM_PX);
}

/**
 * Assert the page scrolled down to the form giveScrollHeadroom() pushed out of
 * the first viewport. Polled because the scroll is smooth-behaviour and
 * therefore asynchronous; the threshold is a fraction of the headroom, so only
 * a real scroll clears it.
 */
export async function expectScrolledToForm(page: Page) {
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(HEADROOM_PX / 3);
}
