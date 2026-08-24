# Non-AJAX feedback is hydrated client-side when a cache swallows it

Non-AJAX feedback is addressed entirely by query arg: a failed or successful submission redirects to `?oriel-errors={formId}` / `?oriel-submitted={formId}` and PHP renders the banner, inline errors, repopulated values, or confirmation on that request. A cache that excludes the query string from its cache key (and does not bypass on it) answers that redirect with the cached bare page — PHP never runs, and all feedback is silently lost while the submission itself completes normally.

Research (`docs/research/query-insensitive-cache-prevalence.md`) established this is a plausible real-world configuration, not a misconfiguration: CloudFront's managed `CachingOptimized` policy — a default-tier console choice — excludes query strings from the cache key *and never forwards them to the origin*, and Cloudflare's "cache everything + ignore query string" is an officially documented recipe. That killed the wontfix option under ADR-0006's posture that Oriel never dictates cache behavior.

The decision: **keep the server-side feedback render as the primary path, and add client-side feedback hydration as the fallback.** The bundled JS (already enqueued whenever a form renders — ADR-0004 explicitly licenses behavioral JS) detects a feedback query arg in the *browser's* URL — which survives every cache tier, since caching affects the served HTML, not the address bar — and, when the DOM lacks the corresponding feedback, fetches it from a REST endpoint and renders it with the same client machinery the AJAX path uses, at full parity: banner, per-field errors, repopulated values, confirmation. The fetch is a `POST` (caches don't store POST — the same bypass assumption the rest of the design already rests on) and its response carries no-cache headers. The endpoint consumes `ErrorState` by its existing key; read-once semantics make the server/client double-consumption question safe — whoever reads first wins, the other finds nothing and no-ops.

## Considered Options

- **Render errors in the POST response itself** (no redirect) — rejected: loses POST/redirect/GET, leaves the confirmation path unsolved, and breaks the observable `?oriel-errors` surface.
- **Wontfix plus a documented cache requirement** ("your cache must vary on the query string") — rejected by the prevalence evidence, and it contradicts ADR-0006's refusal to dictate hosting.
- **Cache-busting arg on the redirect** — useless here by definition: these caches ignore the query string entirely, and CloudFront's worst case never forwards it to the origin.

## Consequences

- Nothing server-side may *depend* on receiving the feedback query args — under CloudFront `CachingOptimized` the origin never sees them, even on a miss. They remain meaningful as a browser-side signal only; the server render is an optimization for the (majority) query-sensitive world, not a guarantee.
- No-JS visitors behind a query-insensitive cache still lose feedback. Accepted: the "works with my FPC setup" audience outranks the no-JS audience, and non-AJAX mode is a consumer choice, not a no-JS contract.
- The feedback query args become load-bearing for the JS trigger and must stay stable.
- The e2e specs that pin the old mechanics (state left unconsumed on a cache hit) describe pre-decision behavior and are rewritten with the fix; the `test.fail()` specs pinning wanted feedback flip to passing.
