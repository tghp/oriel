(function () {
  'use strict';

  /**
   * Captcha provider configuration map.
   *
   * Each provider defines how to check readiness, render a widget, and reset it.
   * Adding a new provider (e.g. hCaptcha) is a single entry here.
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

      const widgetId = config.render(widget, sitekey, function (token) {
        if (tokenInput) {
          tokenInput.value = token;
        }
      });

      widget.dataset.captchaRendered = 'true';

      if (form) {
        captchaWidgets.set(form, { provider, widgetId });
      }
    }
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

    fetch(ajaxUrl, {
      method: 'POST',
      body: new FormData(form),
      credentials: 'same-origin',
    })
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
   * Clear all field-level errors.
   */
  function clearFieldErrors(form) {
    const errorDivs = form.querySelectorAll('[data-error-for]');

    for (const errorDiv of errorDivs) {
      errorDiv.textContent = '';
    }

    const errorFields = form.querySelectorAll('.oriel-field--has-error');

    for (const errorField of errorFields) {
      errorField.classList.remove('oriel-field--has-error');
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
   * Show per-field validation errors.
   *
   * Error keys from REST use raw field IDs (e.g. "name").
   * data-error-for uses input IDs (e.g. "oriel_name").
   */
  function showFieldErrors(form, errors) {
    for (const [key, value] of Object.entries(errors)) {
      const inputId = `oriel_${key}`;
      const errorDiv = form.querySelector(`[data-error-for="${inputId}"]`);

      if (errorDiv) {
        errorDiv.textContent = value;
      }

      // Add error class to the field wrapper.
      const fieldWrapper = form.querySelector(`.oriel-field--${inputId}`);

      if (fieldWrapper) {
        fieldWrapper.classList.add('oriel-field--has-error');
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
   * stylesheet expects.
   */
  const hasValueSelector =
    'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="submit"]), textarea, select';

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
