# Compat mode is a pure-hooks module; core DOM changed where filters couldn't reach

Oriel replaced tghp-mb-contact (Meta Box frontend submission) on existing sites, and the goal was that existing stylesheets apply without changes. Compat mode achieves DOM and class-name parity per-form (`'compat' => 'tghpmb'`) through a module that only registers rendering filters — no forked renderer, no template, no field subclasses. Every callback no-ops for non-compat forms. Pure hooks means one renderer to maintain, and compat exercises the same public filter surface offered to users, keeping those filters honest.

A compat mode emits a **superset** of Oriel's classes, not a substitution: every class-name callback appends its emulated tokens to the class list Oriel built. Oriel's own `oriel-*` classes are the hooks its JS and e2e suite key on — `.oriel-form__message` to clear a previous AJAX banner, `.oriel-field--{inputId}` to flag a field error — so replacing them would force every hook to be re-plumbed through data attributes or duplicated per compat mode. For the consuming stylesheet a superset is CSS-equivalent to a substitution, since every emulated selector still matches. Developer-supplied `class` values survive into compat output as a consequence. An **id** can't be appended to, so where a compat mode needs one gone (the outer wrapper's), the handle moves to a data attribute the renderer always emits rather than being resurrected.

Where filters alone couldn't achieve parity, the **default** DOM was changed for all forms rather than special-cased: the submit block moved outside the fields wrapper, every input gained an input-wrapper div, and `novalidate` / `autocomplete="off"` became default form attributes. Parity gaps that CSS doesn't target were accepted rather than chased: input `id`/`name` format stays `oriel_*`, security fields differ, and the error placeholder div is always present.

## Consequences

- Core markup carries structure that exists for parity (input wrapper div, submit inner wrapper). Removing it breaks compat mode.
- Compat output is verbose: every element carries two sets of class names. That is the price of keeping one set of JS and test hooks for all forms.
- Any behavior a compat mode does need to key on an element by must be a data attribute, not a class or id — those are the compat modes' to rewrite.
- Adding a new compat target means a new filter-only module; if a target ever needs markup filters can't produce, that pressure goes into new core filters or defaults, not a forked renderer.
