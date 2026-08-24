# How common is query-insensitive full-page HTML caching for WordPress sites?

Date: 2026-08-24
Context: issue #7 (`probe/7-query-insensitive-cache`) — Oriel signals form feedback via a query
param (`?oriel-errors=x`). If a full-page cache excludes the query string from its cache key *and*
does not bypass on the presence of a query string, that URL is answered from the cached copy of the
bare page and the feedback never renders.

Location note: the repo keeps ADRs in `docs/adr/` and agent docs in `docs/agents/`; there was no
research-notes convention yet, so `docs/research/` is introduced here as the home for research
notes.

## Research question

Is a cache that serves cached HTML while (a) excluding the query string from the cache key and
(b) not bypassing cache when a query string is present a rare misconfiguration, or a plausible
real-world configuration a WP forms plugin should survive?

Definitions used below:

- **Query-sensitive**: query string is part of the cache key; `?oriel-errors=x` gets its own entry
  (first hit reaches PHP). Safe for Oriel.
- **Bypass-on-query**: URLs with query strings skip the page cache entirely. Safe for Oriel.
- **Allowlist stripping**: a *specific list* of known marketing params (`utm_*`, `gclid`,
  `fbclid`, ...) is removed from the cache key; unknown params still key/bypass normally. Safe for
  Oriel (`oriel-errors` is never on these lists).
- **Query-insensitive**: *all* query strings ignored; bare-page cache served. The failure mode.

## 1. Cloudflare

**Caching HTML requires opt-in.** "The Cloudflare CDN does not cache HTML or JSON by default";
caching it requires a Cache Rule (modern "Eligible for cache") or the legacy Cache Everything page
rule ([Default cache behavior](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/)).

**Default cache key is query-sensitive.** The default cache key uses the "URI with query string",
and the default Caching Level is Standard, which "delivers a different resource each time the query
string changes" ([Cache keys](https://developers.cloudflare.com/cache/how-to/cache-keys/),
[Caching levels](https://developers.cloudflare.com/cache/how-to/set-caching-levels/)). The
zone-wide "Ignore Query String" caching level "only disregards the query string for static file
extensions" — it does *not* make HTML query-insensitive on its own
([Caching levels](https://developers.cloudflare.com/cache/how-to/set-caching-levels/)).

**But the query-insensitive combination is an officially documented recipe.** Cloudflare publishes
a dedicated how-to, "[Cache Everything while ignoring query strings](https://developers.cloudflare.com/cache/troubleshooting/cache-everything-ignore-query-strings/)":
one Cache Rule with "Eligible for cache" + cache key "Ignore query string". The "Ignore query
string" cache-key option is available to Pay-as-you-go customers, not just Enterprise
([Cache Rules settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/)).
Crucially it ignores **all** parameters — Cloudflare's non-Enterprise option is all-or-nothing, so
sites that enable it to stop `utm_*` cache-splitting also swallow `?oriel-errors=x`.

**It is actively recommended in the WP performance scene** as the fix for paid-traffic tracking
params splitting the edge cache — cited here as evidence of practice, e.g.
[WP Speed Fix: "How To Use Cloudflare Cache Everything AND Ignore Query Strings"](https://www.wpspeedfix.com/wiki/cloudflare-cache-everything-ignore-query-strings/)
(recommends Transform Rules stripping tracking params because Page Rules couldn't combine the two),
[wpjohnny: "IGNORE Query Strings when Caching"](https://wpjohnny.com/ignore-query-strings-when-caching/),
[Stack Harbor: "stop UTM parameters from splitting your cache"](https://stackharbor.com/en/knowledge-base/cfops-query-strings-cache-key/).

**Cloudflare's own WP product is safe.** APO "bypasses the cache and attempts to get a new version"
when query parameters are present, with a fixed marketing-param allowlist that is served from cache
([APO query parameters](https://developers.cloudflare.com/automatic-platform-optimization/reference/query-parameters/)).
Likewise the popular Super Page Cache plugin is query-sensitive by default, with a Pro allowlist
feature for marketing params
([Themeisle docs](https://docs.themeisle.com/super-page-cache/bypass-cache-for-specific-query-parameters)).

**Verdict:** not accidental — needs one deliberate Cache Rule — but that rule is an official,
commonly recommended optimization, and the accessible form of it ignores *all* query strings.

## 2. Managed WP hosts

- **WP Engine** — query-sensitive: "Page URLs that have been personalized with query strings will
  be cached as separate pages by Edge Full Page Cache for each unique version of the query string";
  adding "any random argument" is the documented way to *bust* cache
  ([Cache docs](https://wpengine.com/support/cache/)). Separately, `utm_*` and `gclid` are stripped
  before PHP and re-attached after ("sanitizing") — an allowlist; other params require a support
  request to be added ([UTM/Gclid variables](https://wpengine.com/support/utm-gclid-variables-caching/)).
  Unknown args like `oriel-errors` reach PHP.
- **Kinsta** — query strings are a standard cache-*bypass* category (their cache analytics list
  "query strings and UTM parameters" among top bypasses,
  [Kinsta blog](https://kinsta.com/blog/wordpress-cache/)); four `utm_*` params are specially
  cached "to help improve cache efficiency while preserving marketing attribution data"
  ([Server caching docs](https://kinsta.com/docs/wordpress-hosting/caching/site-caching/)).
  Caching *additional* specific query strings requires asking support for custom NGINX rules.
- **SiteGround** — the Speed Optimizer plugin's file cache keys on the URL minus a default
  *ignored-params allowlist* (`fbclid`, `gclid`, `utm_*`, `_ga`, `amp`, etc. — verified in plugin
  source, [`File_Cacher.php`](https://plugins.svn.wordpress.org/sg-cachepress/trunk/core/File_Cacher/File_Cacher.php));
  developers can extend via `sgo_ignored_query_params` / `sgo_bypass_query_params`
  ([custom filters tutorial](https://www.siteground.com/tutorials/wordpress/speed-optimizer/custom-filters/)).
  Unknown params are query-sensitive. The server-side Dynamic Cache's key is not publicly
  documented in detail ([KB](https://www.siteground.com/kb/siteground-dynamic-caching-configuration)).
- **Pressable** (and WordPress.com) — Batcache: the cache key explicitly includes the parsed,
  sorted query (`'query' => $batcache->query` inside the md5'd keys array —
  [Batcache source](https://github.com/Automattic/batcache/blob/master/advanced-cache.php)).
  Query-sensitive. ([Pressable caching types](https://pressable.com/knowledgebase/caching-types-available-pressable/))
- **WordPress VIP** (same family, for norms) — query-sensitive to the point of key-ing on param
  *order*; a 37-param analytics allowlist has values ignored; "the first request for each variant
  will bypass cache" ([VIP docs](https://docs.wpvip.com/caching/page-cache/query-parameter-caching/)).
- **Rocket.net** — full-page caching on Cloudflare Enterprise
  ([Rocket.net blog](https://rocket.net/blog/full-page-caching/)); their cache-key/query-string
  handling is not publicly documented. As an Enterprise Cloudflare deployment they *could* run
  granular or ignore-all keys; unverified.
- **Flywheel** — FlyCache docs describe path exclusions and cookie/session bypasses but do not
  publicly document query-string cache-key behavior
  ([FlyCache](https://getflywheel.com/wordpress-support/what-is-flycache/),
  [exclusions](https://getflywheel.com/wordpress-support/flycache-default-path-exclusions-and-cache-expiration-times/)).

**Verdict:** every host with documented behavior is query-sensitive or bypass-on-query for unknown
params; stripping is always a *named-param allowlist* (marketing params), never a catch-all.

## 3. CDN / proxy norms

- **Amazon CloudFront — the standout risk.** Cache keys are controlled by cache policies. The
  managed **CachingOptimized** policy — presented in the console as the optimized choice — has
  "Query strings included in the cache key: **None**", cookies none, default TTL 24h
  ([managed cache policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html)).
  Two properties make this exactly the failure mode:
  1. With query strings set to None, they are "*not* included in the cache key and are *not*
     automatically included in origin requests" — without an origin request policy, **PHP never
     even sees `?oriel-errors=x`, including on a cache miss**
     ([understand cache policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cache-key-understand-cache-policy.html)).
  2. WordPress core sends no `Cache-Control` on regular front-end pages, so CachingOptimized's
     24-hour *default TTL* applies and HTML gets cached with no further opt-in.
  The `UseOriginCacheControlHeaders` managed policy likewise includes no query strings (there is a
  separate `-QueryStrings` variant for origins that vary on them). So WP behind CloudFront with a
  single managed-policy dropdown selection is a query-insensitive HTML cache.
- **Fastly** — default `vcl_hash` includes `req.url` and `req.http.host`; `req.url` includes the
  query string, so defaults are query-sensitive
  ([vcl_hash reference](https://www.fastly.com/documentation/reference/vcl/subroutines/hash/)).
- **Akamai** — the "Cache Key Query Parameters" Property Manager behavior offers include-all
  (preserve or reorder), include-only-specified, and exclude-only-specified modes
  ([techdocs](https://techdocs.akamai.com/property-mgr/docs/cache-key-query-param)); Download
  Delivery docs state cache keys default to "URLs with full query strings" unless the behavior
  changes that ([DD docs](https://techdocs.akamai.com/download-delivery/docs/cache-key-query-parameters-and-dd)).
  Exclude-all is an available knob (and the DD-product default when the behavior is used), so
  Akamai-fronted WP sites tuned for offload *can* be query-insensitive, but it is a configured
  choice.
- **Varnish** — the builtin `vcl_hash` hashes `req.url` (query-sensitive)
  ([builtin.vcl](https://github.com/varnishcache/varnish-cache/blob/master/bin/varnishd/builtin.vcl)).
  The widely copied WordPress/Varnish template strips a *tracking-param allowlist* via `regsuball`
  (`utm_*`, `gclid`, ...) and trailing `?`, and "preserves other query strings in cache keys"
  ([mattiasgeniar varnish-6.0 template](https://github.com/mattiasgeniar/varnish-6.0-configuration-templates/blob/master/default.vcl)).
  Stripping the *entire* query string is not the common WP recipe.

**Verdict:** proxy defaults are query-sensitive everywhere except CloudFront's managed
"optimized" policies, which are query-insensitive (and query-swallowing) out of the box.

## 4. nginx FastCGI cache recipes

The canonical key in the nginx docs' own example is query-sensitive:
`fastcgi_cache_key localhost:9000$request_uri;` — `$request_uri` is the full original request URI
*including arguments* ([ngx_http_fastcgi_module](https://nginx.org/en/docs/http/ngx_http_fastcgi_module.html#fastcgi_cache_key)).
The popular WP tutorials all use `"$scheme$request_method$host$request_uri"`:
[Linode](https://www.linode.com/docs/guides/how-to-use-nginx-fastcgi-page-cache-with-wordpress/),
[LinuxBabe](https://www.linuxbabe.com/nginx/setup-nginx-fastcgi-cache),
[SpinupWP](https://spinupwp.com/hosting-wordpress-yourself-server-monitoring-caching/),
[DigitalOcean community](https://www.digitalocean.com/community/questions/how-to-setup-fastcgi-cache-for-wordpress-sites).
No mainstream recipe keys on `$uri` (which would drop the query string). A hand-rolled `$uri` key
is possible but would be a deviation from every popular guide.

**Verdict:** query-sensitive by convention; query-insensitive only via a non-standard hand-edit.

## 5. WordPress cache plugins

- **WP Rocket** — "does not cache pages with query strings by default"; a fixed *ignored* list of
  marketing params (utm_*, gclid/gbraid/wbraid, fbclid, msclkid, mc_cid, ...) serves "the standard
  cache file from the bare page URL"; caching other params is opt-in per named param
  ([Caching query strings](https://docs.wp-rocket.me/article/971-caching-query-strings)).
  Unknown params ⇒ uncached, reach PHP. Safe.
- **LiteSpeed Cache** — query string is part of the cache key by default; "Drop Query String" is an
  admin-populated list (per-param opt-in) to ignore marketing params
  ([LSCWP cache settings](https://docs.litespeedtech.com/lscache/lscwp/cache/)). Safe.
- **W3 Total Cache** — "Cache URIs with query string variables" is off by default (query-string
  requests are not page-cached), and the vendor recommends keeping it off; enabling it caches each
  variant separately ([BoldGrid/W3TC page caching guide](https://www.boldgrid.com/support/w3-total-cache/page-caching/),
  [option Q&A](https://www.boldgrid.com/support/question/cache-uris-with-query-string-variables/)). Safe either way.
- **WP Super Cache** — default config has `$wp_cache_no_cache_for_get = 0` (GET-param pages *are*
  cacheable), but the key is built from `$_SERVER['REQUEST_URI']` including the query string;
  tracking-param stripping only activates when `$wpsc_ignore_tracking_parameters` is set (verified
  in [`wp-cache-config-sample.php`](https://plugins.svn.wordpress.org/wp-super-cache/trunk/wp-cache-config-sample.php)
  and [`wp-cache-phase2.php`](https://plugins.svn.wordpress.org/wp-super-cache/trunk/wp-cache-phase2.php),
  `wpsc_remove_tracking_params_from_uri`). Query-sensitive. Safe.

**Verdict:** no mainstream WP cache plugin is query-insensitive, by default or via a single
advertised toggle; "ignore" features are named-param allowlists.

## Judgment

**A default somewhere:** yes — Amazon CloudFront. The managed `CachingOptimized` policy (and
`UseOriginCacheControlHeaders`) excludes all query strings from the cache key *and does not forward
them to the origin*, while its 24h default TTL caches WordPress HTML (WP sends no `Cache-Control`).
A site owner who puts CloudFront in front of WordPress and picks the "optimized" managed policy —
one dropdown — gets exactly the failure mode, in its worst form: `?oriel-errors=x` never reaches
PHP at all, even on a miss.

**A commonly recommended optimization:** yes — Cloudflare "Cache Everything / Eligible for cache" +
"Ignore query string" cache key. It is an officially documented recipe, available below Enterprise,
and pushed by WP performance guides as the fix for marketing params splitting the edge cache. The
non-Enterprise knob is all-or-nothing, so these sites ignore *every* query string, not just
`utm_*`. Deliberate, but not exotic.

**Not a risk (query-sensitive or bypass, with marketing-param allowlists only):** all documented
managed WP hosts (WP Engine, Kinsta, SiteGround, Pressable/Batcache, VIP), Cloudflare APO, Fastly
and Varnish defaults and popular WP VCLs, the standard nginx FastCGI recipes, and all mainstream
cache plugins. Every "ignore params" feature found in the WP-native stack is a *named allowlist* of
marketing params — an unknown arg like `oriel-errors` is never silently collapsed onto the bare
page by any of them.

**Conclusion for Oriel:** query-insensitive full-page HTML caching is *not* a misconfiguration-only
unicorn. It is (a) effectively a default for WordPress behind CloudFront with a managed
"optimized" cache policy and (b) a documented, recommended Cloudflare tuning that real WP sites
apply for ad-traffic hit ratios. A forms plugin should survive it — and because the CloudFront
variant strips the query string from origin requests entirely, any survival strategy that depends
on the server *seeing* the query param (even once, on a cache miss) is insufficient for that case;
feedback delivery needs a channel that does not rely on the URL query string being either a cache
key or visible to PHP (e.g. cookie- or fetch/AJAX-based feedback).
