# Oriel

Developer-first WordPress forms plugin. Forms are defined in code, rendered by the plugin, and processed through a fixed pipeline. No admin UI.

## Language

### Forms

**Form definition**:
The declarative array — `title`, `options`, `fields` — that a developer registers under a form ID via the `oriel_forms` filter. The registry normalizes it (option defaults, field filters) before anything else sees it.
_Avoid_: form config, form configuration (code's `$formConfig` holds a normalized form definition)

**Form ID**:
The string key a form definition is registered under. It names the form everywhere: hook suffixes (`oriel_validate_{$formId}`), query args, the taxonomy term.

**Form options**:
The `options` member of a form definition. Settings that control form behavior (redirect, confirmation, ajax, email, compat) rather than what fields it has.
_Avoid_: settings

**Form registry**:
The per-request collection of all normalized form definitions, built once on `init` from the `oriel_forms` filter.

### Fields

**Field**:
One entry in a form definition's `fields` array — a configuration array (`id`, `name`, `type`, …). Pure data; behavior lives in the field type it names.
_Avoid_: field definition, field config

**Field type**:
A stateless class implementing `FieldInterface`, registered under a type slug, that renders, validates, and sanitizes any field of its type.
_Avoid_: field class, input type

**Control**:
The element in a field the visitor types into or picks from — the `<input>`, `<textarea>` or `<select>`. A field has one, except a radio group, which has one per option. Carries `oriel-field__control` and is described by the field's inline error. The hidden field's input, the checkbox's `value="0"` companion input, and the captcha's widget div are not controls.
_Avoid_: the input (the field's `<input>` specifically, not the concept)

**Inline error**:
A field's own error message, shown against the control that failed — distinct from the message banner, which is per-submission and form-level. The element is always present and empty on a clean render; while it holds a message, three elements are marked: the field wrapper, every control, and the error element itself. Built by two surfaces that must agree, and filtered once server-side like the banner, so a compat mode maps it in one place.
_Avoid_: error placeholder, field error message, validation message

**Transient field**:
A field whose type renders but is never validated, stored, or emailed. The captcha field is the only built-in one.

**Display value**:
The human-readable rendering of a stored value, produced by the field type that owns it — `1` becomes "Yes", an option key becomes its label. Always plain text, never markup (ADR-0010).
_Avoid_: formatted value, label (a label is the field's `name`)

**Captcha provider**:
A verification backend (reCAPTCHA v2, reCAPTCHA v3, Turnstile) that the captcha field delegates server-side token verification to. Registered under a provider slug — reCAPTCHA v2 and v3 are separate providers, not a version flag (ADR-0011).

### Processing

**Submission**:
One processed instance of submitted form data — the event, not the record. A submission exists even when nothing is stored (`delete_after_processing`).
_Avoid_: entry, form post

**Submission post**:
The stored record of a submission: an `oriel_submission` post with field values in `_oriel_`-prefixed meta, tagged with the form's taxonomy term.
_Avoid_: submission record, entry

**Processing pipeline**:
The fixed, ordered sequence of processing steps every submission passes through.
_Avoid_: workflow, chain

**Processing step**:
One stage of the pipeline. Every step runs on every submission; a step that must not act inspects the context and returns it unchanged.

**Processing context**:
The mutable object threaded through the pipeline, carrying the submission's data, errors, and outcome.
_Avoid_: DTO, state object

**Error state**:
The errors and submitted values a failed non-AJAX submission leaves behind for exactly one redirect back to the form. Held in a short-lived transient keyed per visitor — by user ID, or for anonymous visitors by a token in the `oriel_state` cookie. Read once, then cleared.
_Avoid_: session, flash data, stored state

**Feedback hydration**:
The client-side recovery of non-AJAX feedback — errors, submitted values, confirmation — when the served page came from a cache and PHP never rendered it. Triggered by a feedback query arg in the browser's URL when the form's markup shows no feedback.
_Avoid_: rehydration, client-side fallback

**Message banner**:
The form-level success or error notice shown above the form — one per submission outcome, distinct from a field's inline error. Built by two surfaces that must agree: the server render, and oriel.js for an AJAX submission. Its class and attributes are filtered once server-side and handed to the client, so a compat mode maps them in one place.
_Avoid_: notice, flash message, alert

**Security check**:
A pre-validation inspection of a submission that either passes or returns a rejection message. Built-ins: honeypot, rate limit, timing, nonce. Distinct from validation — a failed check rejects the submission wholesale with one generic message; validation produces per-field errors.

### Admin

**Submission viewer**:
The read-only display of a submission post's field values on its admin edit screen. Resolves the form definition from the post's taxonomy term to pair each stored value with its field's label and display value; meta with no matching field is shown separately rather than hidden.
_Avoid_: meta box (the WordPress mechanism, not the concept), submission editor (it never writes)

### Compat

**Compat mode**:
Per-form emulation of another form plugin's DOM structure and class names, so CSS written for that plugin applies unchanged. Its class names are added alongside Oriel's rather than in place of them (ADR-0008), so compat output is a superset. Enabled with the `compat` form option; `tghpmb` is the only built-in mode.

**Compat prefix**:
The per-form field-name prefix (e.g. `_tghpcontact_`) a compat mode uses to reproduce the emulated plugin's element IDs and `aria-labelledby` targets.
