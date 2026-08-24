(function () {
  'use strict';

  /**
   * The form-level banner shown when a submission failed validation. Kept
   * identical to FormRenderer's server-rendered wording, so a visitor sees the
   * same sentence whichever path produced it.
   */
  const VALIDATION_MESSAGE =
    'There were errors with your submission. Please correct them and try again.';

  /** Fallback confirmation, matching FormRenderer's when none is configured. */
  const DEFAULT_CONFIRMATION = 'Your submission has been received.';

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
   * The form this page's URL is carrying feedback for, and which kind of
   * feedback — or null when it carries none.
   *
   * Scroll-to-form and feedback hydration are both driven off these two query
   * args, so they resolve them in one place and cannot disagree about which
   * form a URL names, or which arg wins when it somehow carries both.
   *
   * @returns {{formId: string, kind: 'errors'|'submitted'}|null}
   */
  function feedbackTarget() {
    const params = new URLSearchParams(window.location.search);
    const errorsFor = params.get('oriel-errors');

    if (errorsFor) {
      return { formId: errorsFor, kind: 'errors' };
    }

    const submittedFor = params.get('oriel-submitted');

    return submittedFor ? { formId: submittedFor, kind: 'submitted' } : null;
  }

  /**
   * Scroll-to-form on page load.
   *
   * If the form is inside a hidden toggle, expands it first.
   */
  function handleScrollOnLoad() {
    const target = feedbackTarget();

    if (!target) {
      return;
    }

    const wrapper = document.getElementById(`oriel-${target.formId}`);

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
   * Feedback hydration — recover non-AJAX feedback a cache swallowed.
   *
   * A cache whose key excludes the query string answers the ?oriel-errors /
   * ?oriel-submitted redirect with its stored copy of the bare page, so PHP
   * never runs and no feedback renders. The browser's address bar survives
   * that (caching shapes the served HTML, not the URL), so it is the trigger:
   * when it names a form whose markup carries no feedback, fetch the feedback
   * and render it here at the same parity the server would have. See ADR-0009.
   *
   * The server render stays primary — if PHP rendered anything, the form
   * carries data-oriel-feedback and this does nothing.
   */
  function hydrateFeedback() {
    const rest = window.orielRest;
    const target = feedbackTarget();

    if (!rest || !rest.feedbackUrl || !target) {
      return;
    }

    const form = findForm(target.formId);

    if (!form || form.dataset.orielFeedback) {
      return;
    }

    const body = new FormData();
    body.append('oriel_form_id', target.formId);

    // Logged-in cookie auth needs the wp_rest nonce, or core demotes the
    // request to user 0 and the user-keyed state is invisible to it.
    const nonce = form.querySelector('input[name="_wpnonce"]');

    if (nonce) {
      body.append('_wpnonce', nonce.value);
    }

    fetch(rest.feedbackUrl, {
      method: 'POST',
      body,
      credentials: 'same-origin',
    })
      .then((response) => response.json())
      .then((data) => {
        // Only a well-formed success is feedback. REST error bodies carry a
        // `message` of their own — an unknown form, a stale nonce, a security
        // plugin's 403 — and painting one of those into the page as a
        // confirmation would be worse than the silence this is here to fix.
        if (data && data.success) {
          renderFeedback(form, target.kind, data);
        }
      })
      .catch(() => {
        // Nothing to say: the page is already the pristine form a visitor
        // would otherwise be looking at.
      });
  }

  /**
   * The form on this page registered under a given form ID.
   *
   * Found by its oriel_form_id input rather than the wrapper's id, which
   * oriel_form_wrapper_id lets a site rename (compat mode drops it entirely).
   */
  function findForm(formId) {
    const inputs = document.querySelectorAll('input[name="oriel_form_id"]');

    for (const input of inputs) {
      if (input.value === formId) {
        return input.closest('form');
      }
    }

    return null;
  }

  /**
   * Render fetched feedback into a form, then mark it as carrying feedback so
   * nothing renders it twice.
   */
  function renderFeedback(form, kind, data) {
    // Compat modes rename the wrapper class; the form's parent is the same
    // element in every rendering, so it is the safe fallback.
    const wrapper = form.closest('.oriel-form') || form.parentElement;

    if (kind === 'submitted') {
      showMessage(wrapper, form, data.message || DEFAULT_CONFIRMATION, 'success');
    } else {
      const errors = data.errors || {};

      // No state left — consumed by a server render, or expired. Say nothing
      // rather than banner an empty form.
      if (Object.keys(errors).length === 0) {
        return;
      }

      repopulateValues(form, data.values || {});
      showFieldErrors(form, errors);
      showMessage(wrapper, form, VALIDATION_MESSAGE, 'error');
    }

    form.dataset.orielFeedback = kind;

    // The banner has just changed the page's height under the scroll
    // handleScrollOnLoad already performed.
    wrapper.scrollIntoView({ behavior: 'smooth' });
  }

  /**
   * Put submitted values back into the form's inputs.
   *
   * The one piece of feedback the AJAX path never needed, so it has no
   * existing machinery to reuse. Values are keyed by field ID, which is what
   * the input's oriel[{fieldId}] name carries.
   */
  function repopulateValues(form, values) {
    const controls = [...form.elements];

    for (const [fieldId, value] of Object.entries(values)) {
      const named = controls.filter(
        (control) => control.name === `oriel[${fieldId}]`
      );

      // A checkbox ships with a same-named hidden input holding its unchecked
      // value; that one must keep its 0, or an unchecked box submits as ticked.
      const hasCheckbox = named.some((control) => control.type === 'checkbox');

      for (const control of named) {
        if (control.type === 'checkbox') {
          control.checked = !!value && value !== '0';
        } else if (control.type === 'radio') {
          control.checked = String(control.value) === String(value);
        } else if (!hasCheckbox) {
          control.value = value == null ? '' : value;
        }
      }
    }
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
    const wrapper = form.closest('.oriel-form');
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
          const message = body.message || DEFAULT_CONFIRMATION;
          showMessage(wrapper, form, message, 'success');

          // Reset form and regenerate timing token.
          form.reset();
          regenerateTimingToken(form);
          resetCaptchaWidget(form);
        } else if (body.errors) {
          // Validation errors — show per-field errors.
          showFieldErrors(form, body.errors);

          // Also show a form-level error message.
          showMessage(wrapper, form, VALIDATION_MESSAGE, 'error');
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
   * Show a form-level message.
   */
  function showMessage(wrapper, form, text, type) {
    if (!wrapper) {
      return;
    }

    const div = document.createElement('div');
    div.className = `oriel-form__message oriel-form__message--${type}`;
    div.textContent = text;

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
    hydrateFeedback();
    initToggles();
    initAjaxForms();
    renderCaptchaWidgets();
  }
})();
