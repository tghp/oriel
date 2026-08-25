## Compat Mode

Oriel can emulate the HTML output of other form plugins so existing CSS applies without changes. Compat mode is enabled per-form via the `compat` option.

### tghpmb (tghp-mb-contact / Meta Box Frontend Submission)

Swaps all Oriel class names and DOM attributes to match Meta Box's `rwmb-*` output. Existing stylesheets targeting `.tghpform`, `.rwmb-field`, `.rwmb-label`, `.rwmb-input`, etc. will apply.

```php
$forms['contact_block_generic'] = [
    'options' => [
        'compat'        => 'tghpmb',
        'compat_prefix' => '_tghpcontact_',
        'submit_class'  => 'rwmb-button button button--blue-dark',
    ],
    'fields' => [
        ['id' => 'sender_email', 'name' => 'Email',   'type' => 'email', 'required' => true, 'placeholder' => 'Email'],
        ['id' => 'message',      'name' => 'Message', 'type' => 'text',  'required' => true, 'placeholder' => 'Message'],
    ],
];
```

**What changes:** Outer wrapper class (`tghpform`), form element class/id (`rwmb-form mbfs-form`), fields wrapper (`rwmb-form-fields form`), field wrappers (`rwmb-field rwmb-{type}-wrapper`), label/input wrappers (`rwmb-label`/`rwmb-input`), required span (`rwmb-required`), input classes (`rwmb-{type}`), submit structure (`rwmb-button-wrapper`), the focused/filled state class (`has-value` on both input and field wrapper, as tghp-mb-contact's JS applied it), and `aria-labelledby` attributes using the configured prefix.

**The message banner appends rather than replaces.** The error banner gains `notice notice-error is-dismissible` and `id="rwmb-validation-message"`; the success banner gains `rwmb-confirmation`. Both keep their `oriel-form__message` classes, which the bundled JS uses to find and clear a previous banner — appending is CSS-equivalent for the consuming stylesheet, and substituting would break that. `is-dismissible` is carried for stylesheets that target it and does nothing: Meta Box's frontend output had no dismiss behavior either, since the button comes from wp-admin's JS. Banners built client-side for an AJAX submission get the same treatment (see `oriel_form_message_attrs` in [hooks](hooks.md)).

**What stays the same:** Input `id`/`name` format (still `oriel_*`), security fields, error placeholders, form processing pipeline.
