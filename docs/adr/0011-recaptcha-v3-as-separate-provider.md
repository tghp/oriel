# reCAPTCHA v3 is its own provider slug with a submit-time token, not a version flag

reCAPTCHA v3 could have been a `version` option on the `recaptcha` provider, but it shares almost nothing with v2 beyond the siteverify endpoint: there is no widget to render or reset, the SDK URL embeds the sitekey instead of `render=explicit`, verification is score-based rather than binary, and the token is minted programmatically. It ships as the `recaptcha_v3` slug instead, because both provider maps (`CaptchaStep::PROVIDERS` server-side, `captchaProviders` in `oriel.js`) already key behaviour on the slug — a version flag would have pushed conditionals into every branch of both.

Two contracts widened to carry it:

- `CaptchaProviderInterface::verify()` gained an `array $config` parameter (the captcha field's configuration), because v3 verification is per-form policy — `threshold` (minimum score, default 0.5) and `action` (default `submit`) — not just a token/secret exchange. Verification fails closed: a response without a score or action never passes.
- JS provider entries may implement `execute(sitekey, action)` instead of `render`. v3 tokens expire after ~2 minutes, so they are minted at submit time — inside `handleAjaxSubmit` before the `FormData` snapshot, and via a `preventDefault`-then-`form.submit()` hook on native forms. `execute` never rejects out to the submit path; on failure the token stays empty and the server rejects with the field's inline error, same as an unsolved v2 widget.

The badge is per-field policy (`'badge' => false`): hiding it injects `.grecaptcha-badge{visibility:hidden}` as inline CSS and renders Google's required disclosure text inside the (otherwise empty) widget div, since hiding without the disclosure violates Google's terms.

## Consequences

- Custom providers registered via `oriel_captcha_providers` must accept the third `verify()` parameter, even if unused.
- The verified v3 happy path is untestable end-to-end — Google publishes no always-pass v3 keys — so score/threshold/action logic is unit-tested against a stubbed siteverify, and e2e covers rendering plus the empty-token rejection on both submit paths.
- One page cannot mix v2 and v3 reCAPTCHA forms: each enqueues `api.js` under a different handle with conflicting query args.
