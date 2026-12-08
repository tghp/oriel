(function () {
  'use strict';

  /**
   * Captcha provider configuration map.
   *
   * Each provider defines how to check readiness, render a widget, and reset it.
   * Adding a new provider (e.g. hCaptcha) is a single entry here.
   *
   * A provider with `execute` instead of `render` has no widget: its token is
   * minted at submit time (v3 tokens expire after ~2 minutes, so minting on
   * render would go stale).
   */
  const captchaProviders = {
    recaptcha: {
      isReady() {
        return (
          typeof grecaptcha !== 'undefined' &&
          typeof grecaptcha.render === 'function'
        );
      },
      render(el, sitekey, callback) {
        return grecaptcha.render(el, { sitekey, callback });
      },
      reset(widgetId) {
        grecaptcha.reset(widgetId);
      },
    },
    recaptcha_v3: {
      isReady() {
        return (
          typeof grecaptcha !== 'undefined' &&
          typeof grecaptcha.execute === 'function'
        );
      },
      execute(sitekey, action) {
        return new Promise(function (resolve, reject) {
          grecaptcha.ready(function () {
            // A misconfigured key makes execute() throw synchronously; the
            // promise must still settle or the form hangs mid-submit.
            try {
              grecaptcha.execute(sitekey, { action }).then(resolve, reject);
            } catch (err) {
              reject(err);
            }
          });
        });
      },
      reset() {
        // Nothing to reset — tokens are single-use and minted per submit.
      },
    },
    turnstile: {
      isReady() {
        return (
          typeof turnstile !== 'undefined' &&
          typeof turnstile.render === 'function'
        );
      },
      render(el, sitekey, callback) {
        return turnstile.render(el, { sitekey, callback });
      },
      reset(widgetId) {
        turnstile.reset(widgetId);
      },
    },
  };

  /** @type {Map<HTMLFormElement, {provider: string, widgetId: *}>} */
  const captchaWidgets = new Map();

  /**
   * Render all uninitialized captcha widgets whose provider SDK is ready.
   */
  function renderCaptchaWidgets() {
    const widgets = document.querySelectorAll('.oriel-captcha');

    for (const widget of widgets) {
      if (widget.dataset.captchaRendered) {
        continue;
      }

      const provider = widget.dataset.captchaProvider;
      const sitekey = widget.dataset.captchaSitekey;
      const config = captchaProviders[provider];

      if (!config || !config.isReady()) {
        continue;
      }

      const form = widget.closest('form');
      const tokenInput = form
        ? form.querySelector('input[name="oriel[_captcha_token]"]')
        : null;

      let widgetId = null;

      if (config.render) {
        widgetId = config.render(widget, sitekey, function (token) {
          if (tokenInput) {
            tokenInput.value = token;
          }
        });
      }

      widget.dataset.captchaRendered = 'true';

      if (form) {
        captchaWidgets.set(form, {
          provider,
          widgetId,
          sitekey,
          action: widget.dataset.captchaAction || 'submit',
        });

        // Submit-time providers on non-AJAX forms need their own hook to mint
        // the token; AJAX forms mint theirs inside handleAjaxSubmit.
        if (config.execute && !form.hasAttribute('data-oriel-ajax')) {
          form.addEventListener('submit', function (e) {
            e.preventDefault();
            executeCaptcha(form).then(function () {
              // Native submit — doesn't re-fire this listener.
              form.submit();
            });
          });
        }
      }
    }
  }

  /**
   * Mint a submit-time captcha token for a form and write it into the hidden
   * input. Resolves immediately for widget-based providers; never rejects —
   * on failure the token stays empty and the server rejects the submission
   * with the field's inline error.
   */
  function executeCaptcha(form) {
    const info = captchaWidgets.get(form);
    const config = info && captchaProviders[info.provider];

    if (!config || !config.execute) {
      return Promise.resolve();
    }

    const tokenInput = form.querySelector('input[name="oriel[_captcha_token]"]');

    return config
      .execute(info.sitekey, info.action)
      .then(function (token) {
        if (tokenInput) {
          tokenInput.value = token;
        }
      })
      .catch(function () {});
  }

  /**
   * Reset the captcha widget for a given form (after successful AJAX submit).
   */
  function resetCaptchaWidget(form) {
    const info = captchaWidgets.get(form);

    if (!info) {
      return;
    }

    const config = captchaProviders[info.provider];

    if (config) {
      config.reset(info.widgetId);
    }

    const tokenInput = form.querySelector(
      'input[name="oriel[_captcha_token]"]'
    );

    if (tokenInput) {
      tokenInput.value = '';
    }
  }

  // Global callback invoked by the captcha SDK once it has loaded.
  window.orielCaptchaReady = renderCaptchaWidgets;

  /**
   * The wrapper element for a form id.
   *
   * The marker attribute is the handle, since a compat mode may have emptied
   * the wrapper id. Matched by comparing attribute values rather than by
   * building a selector out of the id: the only caller takes it from a query
   * arg, and an unbalanced quote there would make querySelector throw and take
   * the rest of init() down with it.
   *
   * The id lookup is the fallback for HTML cached before the marker existed —
   * the same ADR-0009 stale-page case handleAjaxSubmit guards against.
   */
  function findFormWrapper(formId) {
    const wrappers = document.querySelectorAll('[data-oriel-form-wrapper]');

    for (const wrapper of wrappers) {
      if (wrapper.dataset.orielFormWrapper === formId) {
        return wrapper;
      }
    }

    return document.getElementById(`oriel-${formId}`);
  }

  /**
   * Scroll-to-form on page load.
   *
   * Checks for ?oriel-errors={id} or ?oriel-submitted={id} query params.
   * If the form is inside a hidden toggle, expands it first.
   */
  function handleScrollOnLoad() {
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('oriel-errors') || params.get('oriel-submitted');

    if (!targetId) {
      return;
    }

    const wrapper = findFormWrapper(targetId);

    if (!wrapper) {
      return;
    }

    // If inside a hidden toggle container, expand it first.
    const hiddenParent = wrapper.closest('[hidden]');

    if (hiddenParent) {
      const toggleBtn = document.querySelector(
        `[aria-controls="${hiddenParent.id}"]`
      );

      if (toggleBtn) {
        hiddenParent.removeAttribute('hidden');
        toggleBtn.setAttribute('aria-expanded', 'true');
      }
    }

    wrapper.scrollIntoView({ behavior: 'smooth' });
  }

  /**
   * Bind toggle buttons.
   *
   * Toggles hidden/aria-expanded on the target element.
   */
  function initToggles() {
    const toggles = document.querySelectorAll('.oriel-form__toggle');

    for (const toggle of toggles) {
      toggle.addEventListener('click', handleToggle);
    }
  }

  function handleToggle(e) {
    const btn = e.currentTarget;
    const targetId = btn.getAttribute('aria-controls');

    if (!targetId) {
      return;
    }

    const target = document.getElementById(targetId);

    if (!target) {
      return;
    }

    const isHidden = target.hasAttribute('hidden');

    if (isHidden) {
      target.removeAttribute('hidden');
      btn.setAttribute('aria-expanded', 'true');
    } else {
      target.setAttribute('hidden', '');
      btn.setAttribute('aria-expanded', 'false');
    }
  }

  /**
   * A control: the element in a field the visitor types into or picks from.
   *
   * One definition, shared by the two behaviours that mark controls up — error
   * state lands on every control in a failed field, has-value on the same set
   * minus checkboxes and radios, which hold no text for a floating label to
   * move out of the way of. The hidden companion input a checkbox field emits,
   * the hidden field type, and the captcha's widget div are not controls and
   * match neither.
   */
  const controlExcludes = ':not([type="hidden"]):not([type="submit"])';
  const controlSelector = `input${controlExcludes}, textarea, select`;
  const hasValueSelector =
    `input${controlExcludes}:not([type="checkbox"]):not([type="radio"]),` +
    ' textarea, select';

  function markControls(root, classes, add) {
    for (const control of root.querySelectorAll(controlSelector)) {
      toggleClasses(control, classes, add);
    }
  }

  /**
   * Initialize AJAX submission on forms with [data-oriel-ajax].
   */
  function initAjaxForms() {
    const forms = document.querySelectorAll('form[data-oriel-ajax]');

    for (const form of forms) {
      form.addEventListener('submit', handleAjaxSubmit);
    }
  }

  function handleAjaxSubmit(e) {
    e.preventDefault();

    const form = e.currentTarget;
    const ajaxUrl = form.getAttribute('data-oriel-ajax');
    // The class is the fallback for HTML cached before the marker existed —
    // exactly ADR-0009's stale-page case, where losing the wrapper would mean
    // losing all AJAX feedback silently.
    const wrapper = form.closest('[data-oriel-form-wrapper], .oriel-form');
    const submitBtn = form.querySelector('[type="submit"]');

    // Prevent double submit.
    if (form.classList.contains('oriel-form--submitting')) {
      return;
    }

    // Clear previous messages and field errors.
    clearMessages(wrapper);
    clearFieldErrors(form);

    form.classList.add('oriel-form--submitting');

    if (submitBtn) {
      submitBtn.disabled = true;
    }

    // The captcha token (for submit-time providers) must land in the hidden
    // input before the FormData snapshot is taken.
    executeCaptcha(form)
      .then(() =>
        fetch(ajaxUrl, {
          method: 'POST',
          body: new FormData(form),
          credentials: 'same-origin',
        })
      )
      .then((response) => {
        return response.json().then((data) => {
          return { status: response.status, body: data };
        });
      })
      .then((result) => {
        const { body } = result;

        if (body.success) {
          // Redirect if requested.
          if (body.redirect) {
            dispatchSuccess(form);
            window.location.href = body.redirect;
            return;
          }

          // Show success message.
          const message = body.message || 'Your submission has been received.';
          showMessage(wrapper, form, message, 'success');

          // Reset form and regenerate timing token.
          form.reset();
          syncHasValue(form);
          regenerateTimingToken(form);
          resetCaptchaWidget(form);

          dispatchSuccess(form);
        } else if (body.errors) {
          // Validation errors — show per-field errors.
          showFieldErrors(form, body.errors);

          // Also show a form-level error message.
          showMessage(
            wrapper,
            form,
            'There were errors with your submission. Please correct them and try again.',
            'error'
          );
        } else {
          // Security or generic error.
          const errorMsg = body.message || 'Submission rejected.';
          showMessage(wrapper, form, errorMsg, 'error');
        }
      })
      .catch(() => {
        showMessage(
          wrapper,
          form,
          'An error occurred. Please try again.',
          'error'
        );
      })
      .finally(() => {
        form.classList.remove('oriel-form--submitting');

        if (submitBtn) {
          submitBtn.disabled = false;
        }

        if (wrapper) {
          wrapper.scrollIntoView({ behavior: 'smooth' });
        }
      });
  }

  /**
   * Announce a successful AJAX submission: `oriel:success` on the <form>,
   * bubbling, with `detail.formId`. A public contract (docs/hooks.md),
   * so sites can track conversions without reaching into this file.
   *
   * dispatchEvent reports a listener's exception rather than rethrowing it,
   * so a broken listener can't turn a success into the catch-all error banner.
   */
  function dispatchSuccess(form) {
    form.dispatchEvent(
      new CustomEvent('oriel:success', {
        bubbles: true,
        detail: { formId: form.dataset.orielForm },
      })
    );
  }

  /**
   * Clear any existing form-level messages.
   *
   * Keyed on Oriel's own class, which every banner keeps: a compat mode
   * appends its selectors to this one rather than replacing it.
   */
  function clearMessages(wrapper) {
    if (!wrapper) {
      return;
    }

    const messages = wrapper.querySelectorAll('.oriel-form__message');

    for (const message of messages) {
      message.remove();
    }
  }

  /**
   * The class tokens a field in error carries on each of the three elements
   * that mark it, as the server resolved them (a compat mode maps them there,
   * so the mapping doesn't live here). Falls back to Oriel's own defaults if
   * the attribute is missing or unparseable — ADR-0009's stale-page case.
   */
  const fieldErrorDefaults = {
    field: 'oriel-field--has-error',
    control: 'oriel-field__control--has-error',
    error: '',
  };

  function fieldErrorClasses(form) {
    let config = fieldErrorDefaults;

    if (form && form.dataset.orielFieldErrors) {
      try {
        config = {
          ...fieldErrorDefaults,
          ...JSON.parse(form.dataset.orielFieldErrors),
        };
      } catch (err) {
        // Unparseable: the defaults config already holds stand.
      }
    }

    // Each slot may hold several tokens once a compat mode has appended its
    // own, so they split on whitespace as the has-value classes do.
    return {
      field: classList(config.field),
      control: classList(config.control),
      error: classList(config.error),
    };
  }

  /**
   * Clear all field-level errors: the messages and all three token sets.
   */
  function clearFieldErrors(form) {
    const classes = fieldErrorClasses(form);

    for (const errorEl of form.querySelectorAll('[data-error-for]')) {
      errorEl.textContent = '';
      toggleClasses(errorEl, classes.error, false);
    }

    // Scoped to the fields, as showFieldErrors is: the honeypot and the
    // security inputs live outside any field and are not controls.
    for (const field of form.querySelectorAll('[data-oriel-field]')) {
      toggleClasses(field, classes.field, false);
      markControls(field, classes.control, false);
    }
  }

  /**
   * The class list and attributes a message banner of this type carries, as
   * the server resolved them (a compat mode filters them server-side, so the
   * mapping lives there and not here). Falls back to Oriel's own defaults if
   * the attribute is missing or unparseable.
   */
  function messageConfig(form, type) {
    const fallback = {
      class: `oriel-form__message oriel-form__message--${type}`,
      attrs: {},
    };

    if (!form || !form.dataset.orielMessages) {
      return fallback;
    }

    let config;

    try {
      config = JSON.parse(form.dataset.orielMessages)[type];
    } catch (err) {
      return fallback;
    }

    if (!config) {
      return fallback;
    }

    // ?? not ||, so a filter that deliberately emptied the class list gets the
    // same empty class here as it does server-side.
    return {
      class: config.class ?? fallback.class,
      attrs: config.attrs ?? {},
    };
  }

  /**
   * Show a form-level message, structurally identical to the banner PHP
   * renders for the same form and type — same classes, attributes, and <p>.
   */
  function showMessage(wrapper, form, text, type) {
    if (!wrapper) {
      return;
    }

    const config = messageConfig(form, type);

    const div = document.createElement('div');
    div.className = config.class;

    for (const [name, value] of Object.entries(config.attrs)) {
      div.setAttribute(name, value);
    }

    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    div.appendChild(paragraph);

    wrapper.insertBefore(div, form);
  }

  /**
   * Show per-field validation errors, marking up exactly what a PHP render of
   * the same failure would: the message, plus the error tokens on the error
   * element, the field wrapper and every control in it.
   *
   * Error keys from REST use raw field IDs (e.g. "name").
   * data-error-for uses input IDs (e.g. "oriel_name").
   */
  function showFieldErrors(form, errors) {
    const classes = fieldErrorClasses(form);

    for (const [key, value] of Object.entries(errors)) {
      const inputId = `oriel_${key}`;
      const errorEl = form.querySelector(`[data-error-for="${inputId}"]`);

      if (errorEl) {
        errorEl.textContent = value;
        toggleClasses(errorEl, classes.error, true);
      }

      const fieldWrapper = form.querySelector(`.oriel-field--${inputId}`);

      if (fieldWrapper) {
        toggleClasses(fieldWrapper, classes.field, true);
        markControls(fieldWrapper, classes.control, true);
      }
    }
  }

  /**
   * Has-value state.
   *
   * Fields get a has-value class while focused, or whenever they hold a value.
   * This is what lets CSS float/shrink labels out of the way of typed content.
   * The class lands on both the input and its field wrapper so styles can hook
   * onto either.
   *
   * The class names come from the form's data attributes rather than being
   * hardcoded, so a compat mode (e.g. tghpmb) can serve the names its existing
   * stylesheet expects. The elements it applies to are hasValueSelector, the
   * control set minus checkboxes and radios.
   */
  function initHasValue() {
    const forms = document.querySelectorAll('form[data-oriel-form]');

    for (const form of forms) {
      form.addEventListener('focusin', handleHasValueFocus);
      form.addEventListener('focusout', handleHasValueBlur);

      // Server-rendered values (repopulated after a non-AJAX error) count too.
      syncHasValue(form);
    }
  }

  function handleHasValueFocus(e) {
    if (!e.target.matches(hasValueSelector)) {
      return;
    }

    setHasValue(e.currentTarget, e.target, true);
  }

  function handleHasValueBlur(e) {
    if (!e.target.matches(hasValueSelector)) {
      return;
    }

    setHasValue(e.currentTarget, e.target, Boolean(e.target.value));
  }

  /**
   * Re-evaluate every field in a form — used on load and after form.reset().
   */
  function syncHasValue(form) {
    const inputs = form.querySelectorAll(hasValueSelector);

    for (const input of inputs) {
      setHasValue(form, input, Boolean(input.value));
    }
  }

  function setHasValue(form, input, hasValue) {
    const inputClasses = classList(form.dataset.orielHasValueInput);
    const fieldClasses = classList(form.dataset.orielHasValueField);
    const field = input.closest('[data-oriel-field]');

    toggleClasses(input, inputClasses, hasValue);

    if (field) {
      toggleClasses(field, fieldClasses, hasValue);
    }
  }

  /**
   * Split a class attribute value into individual class names.
   */
  function classList(value) {
    return (value || '').split(/\s+/).filter(Boolean);
  }

  function toggleClasses(el, classes, add) {
    if (!classes.length) {
      return;
    }

    if (add) {
      el.classList.add(...classes);
    } else {
      el.classList.remove(...classes);
    }
  }

  /**
   * Regenerate the timing token after a successful AJAX submission.
   */
  function regenerateTimingToken(form) {
    const tokenInput = form.querySelector('[name="_oriel_tk"]');

    if (tokenInput) {
      tokenInput.value = btoa(String(Math.floor(Date.now() / 1000)));
    }
  }

  // Initialize on DOM ready.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  function init() {
    handleScrollOnLoad();
    initToggles();
    initAjaxForms();
    initHasValue();
    renderCaptchaWidgets();
  }
})();
