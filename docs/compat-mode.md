## Compat Mode

Oriel can emulate the HTML output of other form plugins so existing CSS applies without changes. Compat mode is enabled per-form via the `compat` option.

### tghpmb (tghp-mb-contact / Meta Box Frontend Submission)

Adds Meta Box's `rwmb-*` class names and DOM attributes alongside Oriel's own. Existing stylesheets targeting `.tghpform`, `.rwmb-field`, `.rwmb-label`, `.rwmb-input`, etc. will apply.

```php
$forms['contact_block_generic'] = [
    'options' => [
        'compat'        => 'tghpmb',
        'compat_prefix' => '_tghpcontact_',
        'class'         => 'contact-block',
        'submit_class'  => 'rwmb-button button button--blue-dark',
    ],
    'fields' => [
        ['id' => 'sender_email', 'name' => 'Email',   'type' => 'email', 'required' => true, 'placeholder' => 'Email'],
        ['id' => 'message',      'name' => 'Message', 'type' => 'text',  'required' => true, 'placeholder' => 'Message'],
    ],
];
```

**Class names are a superset, not a substitution.** Every class-name callback *appends* its Meta Box tokens to the class list Oriel built, so a compat form carries both namings — Oriel's tokens first, then any developer-supplied `class`, then the compat tokens:

```html
<div class="oriel-form oriel-form--contact_block_generic contact-block tghpform tghpform--contact_block_generic">
  <form class="oriel-form__form rwmb-form mbfs-form" ...>
    <div class="oriel-form__fields rwmb-form-fields form" id="form_contact_block_generic">
      <div class="oriel-field oriel-field--email oriel-field--oriel_sender_email rwmb-field rwmb-email-wrapper field-sender_email required">
```

This is deliberate. Oriel's `oriel-*` classes are what the bundled JS and the e2e suite hook onto — `.oriel-form__message` to clear a previous AJAX banner, `.oriel-field--{inputId}` to flag a field error — so replacing them would force every hook to be re-plumbed through data attributes or duplicated in each compat mode. For the consuming stylesheet a superset is CSS-equivalent to a substitution: every Meta-Box-era selector still matches. See [ADR-0008](adr/0008-compat-mode-pure-hooks.md).

**What compat adds:** the `tghpform` wrapper tokens, form element classes (`rwmb-form mbfs-form`) and id (the bare form ID), fields wrapper (`rwmb-form-fields form`) and its `form_{id}` id, field wrappers (`rwmb-field rwmb-{type}-wrapper field-{id}`, plus a bare `required`), label/input wrappers (`rwmb-label`/`rwmb-input`), required span (`rwmb-required`), control classes (`rwmb-{type}`, on every control including each radio in a group), submit structure (`rwmb-field rwmb-button-wrapper rwmb-form-submit` > `rwmb-input`), a bare `has-value` alongside Oriel's focused/filled state classes (as tghp-mb-contact's JS applied it), the `rwmb_submit` name/value pair on the submit button, and `aria-labelledby` attributes using the configured prefix.

Per-field inline errors get the same treatment. jQuery-validation marked two elements on a failed field, so compat appends `rwmb-error` to both — the control and the `<p>` carrying the message — and nothing to the field wrapper, which Meta Box left alone:

```html
<input id="oriel_sender_email" class="oriel-field__control rwmb-email oriel-field__control--has-error rwmb-error"
       aria-describedby="_tghpcontact_sender_email-error">
<p class="oriel-field__error rwmb-error" id="_tghpcontact_sender_email-error" data-error-for="oriel_sender_email">Email is required.</p>
```

The error element's id is rewritten to `{compat_prefix}{fieldId}-error` (an id can't be appended to), matching the ids the module already builds for `aria-labelledby`, and the control's `aria-describedby` follows it. Errors applied client-side for an AJAX submission are token-for-token identical — see `oriel_field_error_classes` in [hooks](hooks.md).

The message banner is part of the same posture: the error banner gains `notice notice-error is-dismissible` and `id="rwmb-validation-message"`, the success banner gains `rwmb-confirmation`, and both keep their `oriel-form__message` classes. `is-dismissible` is carried for stylesheets that target it and does nothing: Meta Box's frontend output had no dismiss behavior either, since the button comes from wp-admin's JS. Banners built client-side for an AJAX submission get the same treatment (see `oriel_form_message_attrs` in [hooks](hooks.md)).

Meta Box's `<label>` carried no class of its own, so there is nothing to append there and Oriel's `oriel-field__label` rides through unchanged.

**The one thing compat removes** is the outer wrapper's `id`. Meta Box emitted no id on that element, and unlike a class an id can't be appended to. Anything needing a handle there uses the `data-oriel-form-wrapper="{formId}"` attribute the renderer always emits — which is how `oriel.js` finds the form to scroll to after a failed non-AJAX submit.

**What stays the same:** Input `id`/`name` format (still `oriel_*`), security fields, form processing pipeline. The error element is always present rather than injected on failure, as it is for every form.
