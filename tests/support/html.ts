/**
 * The _oriel_tk value FormRenderer emitted into a rendered page, or undefined
 * if there is no form on it. Every non-AJAX POST a spec builds by hand has to
 * carry one or TimingCheck rejects the submission.
 */
export function timingToken(html: string): string | undefined {
  return html.match(/name="_oriel_tk"[^>]*value="([^"]*)"/)?.[1];
}

/**
 * Normalize rendered form HTML for snapshot comparison: security field values
 * change every render (timing token) or per session (nonce) and must not
 * churn snapshots. Structure — including the fields' presence — is preserved.
 */
export function normalizeFormHtml(html: string): string {
  return html
    .replace(
      /(<input[^>]*name="_oriel_tk"[^>]*value=")[^"]*(")/g,
      '$1__ORIEL_TK__$2',
    )
    .replace(
      /(<input[^>]*name="_oriel_nonce"[^>]*value=")[^"]*(")/g,
      '$1__ORIEL_NONCE__$2',
    );
}
