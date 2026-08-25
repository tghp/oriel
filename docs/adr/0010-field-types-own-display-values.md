# Field types own their display value, and it is plain text

A stored value is not a display value. `CheckboxField::sanitize()` stores `1` or `0`; select and radio store the option *key*, while the human label lives in the field's `options` map. A submission viewer that echoes meta verbatim shows "1" and "opt_a". The knowledge needed to turn a stored value back into something a human reads — the same `options` map the field already renders with — belongs to the field type, so `FieldInterface` gains `displayValue(array $field, $value): string`, defaulted on `AbstractField` to the raw value and overridden by checkbox (Yes/No) and by select and radio (key ⇒ option label). Textarea needs no override: it stores what a human typed, and its newlines are a CSS concern (below). The alternative — a `switch` on `$field['type']` inside the viewer — was rejected because it puts field-type knowledge outside the field type, and every new type has to remember to update a file it otherwise never touches.

**`displayValue()` returns plain text, never markup.** This is the load-bearing half of the decision. Returning escaped HTML would let each type render its own `<br>` and `mailto:` links, but custom field types are a documented public extension point (`docs/fields.md`) — third parties implement `FieldInterface` themselves. Making every implementer individually responsible for escaping attacker-supplied data means one type that forgets `esc_html()` is stored XSS in wp-admin. Plain text makes the submission viewer the single escaping chokepoint that no extension can bypass. Newlines are handled with `white-space: pre-wrap` in CSS rather than markup.

Adding a method to `FieldInterface` breaks any third-party type that implements it directly. Accepted: the plugin is not deployed anywhere yet, and every built-in type extends `AbstractField`, so nothing in-tree changes.

## Consequences

- Values cannot be rendered as links, images, or any other markup. `mailto:` on an email field is the concrete loss. Revisiting means a typed return or an opt-in markup channel, not relaxing the escaping rule.
- `displayValue()` is presentation only — storage, validation, and email output are unaffected and keep reading raw meta.
- `oriel_admin_display_value` (`$value, $field, $postId`) filters the result, so consumers can format a stored ID into something human without subclassing. It is also plain text, for the same reason.
