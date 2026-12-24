(() => {
  'use strict';

  const nameInput = document.getElementById('cf-name');
  if (nameInput) {
    nameInput.placeholder = Math.random() < 0.5 ? 'John Doe' : 'Jane Doe';
  }

  const form = document.getElementById('contact-form');
  if (!form) return;

  // Single source of truth: the <form action> in index.html (also the no-JS fallback).
  const ENDPOINT = form.action;
  const submit = document.getElementById('cf-submit');
  const status = document.getElementById('cf-status');

  const setStatus = (kind, html) => {
    status.className = `form-status${kind ? ` ${kind}` : ''}`;
    status.innerHTML = html;
  };

  // Inline per-field errors — JS takes over from the native bubbles;
  // without JS the `required` attributes still guard the POST fallback.
  form.noValidate = true;

  const FIELDS = ['name', 'email', 'message'];

  const messageFor = (input) => {
    if (input.validity.valueMissing) {
      if (input.name === 'name') return 'Please enter your name.';
      if (input.name === 'email') return 'Please enter your email address.';
      return 'Please enter a message.';
    }
    if (input.validity.typeMismatch || input.validity.patternMismatch) {
      return 'Please enter a valid email address.';
    }
    return input.validationMessage;
  };

  const setFieldError = (input, message) => {
    const error = document.getElementById(`${input.id}-error`);
    input.closest('.field').classList.toggle('invalid', Boolean(message));
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
    error.textContent = message;
  };

  const validate = () => {
    let firstInvalid = null;
    for (const name of FIELDS) {
      const input = form.elements[name];
      const message = input.validity.valid ? '' : messageFor(input);
      setFieldError(input, message);
      if (message && !firstInvalid) firstInvalid = input;
    }
    if (firstInvalid) firstInvalid.focus();
    return !firstInvalid;
  };

  for (const name of FIELDS) {
    const input = form.elements[name];
    input.addEventListener('input', () => setFieldError(input, ''));
  }

  // Set while a send is in flight. The disabled button stops a second human
  // submit; this also stops the WebMCP tool, which never clicks the button.
  let sending = false;

  // Cloudflare Turnstile. Its script is large, so the page does not load it:
  // loadTurnstile() adds it once, when the visitor nears, focuses, points at,
  // or touches the form, or when a send needs a token. The widget is then
  // rendered into #cf-turnstile from that element's data attributes and keeps
  // its token in a hidden cf-turnstile-response field inside the form. Tokens
  // are single-use, so the widget is reset after every send attempt.
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const TURNSTILE_WIDGET = '#cf-turnstile';
  // How long a send waits for the check to finish. The POST below has the same limit.
  const TOKEN_WAIT_MS = 15000;
  const turnstileToken = () => {
    const field = form.elements['cf-turnstile-response'];
    return field && typeof field.value === 'string' ? field.value : '';
  };
  const resetTurnstile = () => {
    try {
      if (window.turnstile) window.turnstile.reset(TURNSTILE_WIDGET);
    } catch {
      // The widget is gone or never rendered; the next send reports it.
    }
  };

  // One function per send that is waiting for a token.
  const tokenWakers = new Set();

  let turnstileRendered = false;
  const renderTurnstile = () => {
    if (turnstileRendered) return true;
    const container = document.getElementById('cf-turnstile');
    if (!container || !window.turnstile || typeof window.turnstile.render !== 'function') return false;
    // Turnstile documents a 300px minimum width for its flexible size.
    const narrow = container.clientWidth > 0 && container.clientWidth < 300;
    window.turnstile.render(TURNSTILE_WIDGET, {
      sitekey: container.dataset.sitekey,
      action: container.dataset.action,
      size: narrow ? 'compact' : container.dataset.size,
      appearance: container.dataset.appearance,
      callback: (token) => {
        for (const wake of [...tokenWakers]) wake(token);
      },
    });
    turnstileRendered = true;
    return true;
  };

  // Resolves to whether the widget rendered; never rejects. A failed load leaves
  // no script element behind and is forgotten, so the next call starts again.
  let turnstileLoad = null;
  const loadTurnstile = () => {
    if (turnstileLoad) return turnstileLoad;
    turnstileLoad = new Promise((resolve) => {
      const script = document.createElement('script');
      const fail = () => {
        script.remove();
        turnstileLoad = null;
        resolve(false);
      };
      script.src = TURNSTILE_SRC;
      script.async = true;
      script.addEventListener('load', () => {
        try {
          if (renderTurnstile()) resolve(true);
          else fail();
        } catch {
          fail();
        }
      });
      script.addEventListener('error', fail);
      document.head.appendChild(script);
    });
    return turnstileLoad;
  };

  // Resolves to { token, reason }. Without a token, reason is 'unavailable' when
  // Turnstile could not load and 'timeout' when the check did not finish in time.
  const waitForToken = () => new Promise((resolve) => {
    let timer;
    const finish = (token, reason = '') => {
      clearTimeout(timer);
      tokenWakers.delete(finish);
      resolve({ token, reason });
    };
    tokenWakers.add(finish);
    timer = setTimeout(() => finish('', 'timeout'), TOKEN_WAIT_MS);
    loadTurnstile().then((loaded) => {
      if (!loaded) finish('', 'unavailable');
      else if (turnstileToken()) finish(turnstileToken());
    });
  });

  // Start the load a little before it is needed. loadTurnstile() is idempotent,
  // so these stay attached and double as retries after a failed load.
  const startTurnstile = () => { loadTurnstile(); };
  for (const type of ['focusin', 'pointerenter', 'touchstart']) {
    form.addEventListener(type, startTurnstile, { passive: true });
  }
  if (typeof window.IntersectionObserver === 'function') {
    const observer = new window.IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      startTurnstile();
    }, { rootMargin: '100% 0px' });
    observer.observe(form);
  } else {
    startTurnstile();
  }

  // Shared by the human submit handler and the WebMCP tool below. Resolves to
  // 'sent', 'failed', or the reason there was no token to send with.
  const send = async () => {
    sending = true;
    submit.disabled = true;
    submit.textContent = 'Sending…';
    setStatus('', '');

    // Read before the wait below, so what goes out is what was checked and
    // confirmed, not what the form was changed to in the meantime.
    const values = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      message: form.message.value.trim(),
      company: form.company.value,
    };

    let token = turnstileToken();
    if (!token) {
      setStatus('', 'Running a quick security check. If a checkbox appears above the button, complete it.');
      const waited = await waitForToken();
      if (!waited.token) {
        setStatus('error', waited.reason === 'unavailable'
          ? 'The security check could not load, so the message was not sent. Email <a href="mailto:contact@burrowsapps.com">contact@burrowsapps.com</a> instead, or try again.'
          : 'The security check has not finished. If a checkbox appeared above the button, complete it, then send again.');
        submit.disabled = false;
        submit.textContent = 'Send message';
        sending = false;
        return waited.reason;
      }
      token = waited.token;
      setStatus('', '');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...values, 'cf-turnstile-response': token }),
      signal: controller.signal,
    }).catch(() => null);

    clearTimeout(timer);
    resetTurnstile();
    const sent = Boolean(response && response.ok);
    if (sent) {
      form.reset();
      setStatus('ok', "Message sent — thanks. I'll get back to you soon.");
    } else {
      setStatus('error',
        'Something went wrong. Email <a href="mailto:contact@burrowsapps.com">contact@burrowsapps.com</a> '
        + 'or reach out on <a href="https://linkedin.com/company/burrows-applications" target="_blank" rel="noopener">LinkedIn</a>.');
    }
    submit.disabled = false;
    submit.textContent = 'Send message';
    sending = false;
    return sent ? 'sent' : 'failed';
  };

  // Spaces around a value are never meant, and a value of only spaces is an
  // empty field, which `required` alone does not see. Trimming in place lets
  // the checks below report it as missing, and shows the visitor what is sent.
  const trimFields = () => {
    for (const name of FIELDS) {
      const input = form.elements[name];
      const trimmed = input.value.trim();
      if (trimmed !== input.value) input.value = trimmed;
    }
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (sending) return;
    trimFields();
    if (!validate()) return;
    await send();
  });

  // WebMCP (https://webmachinelearning.github.io/webmcp/): lets an AI agent in
  // the visitor's browser use this form as a tool. Does nothing where the API is
  // absent. document.modelContext is the current entry point; older Chrome
  // builds used navigator.modelContext.
  const runTool = async (input) => {
    // Checked before the fields are filled, so a second call cannot overwrite
    // the message that is being sent.
    if (sending) {
      return { status: 'busy', message: 'Another message is being sent. Wait for it to finish, then try again.' };
    }
    const values = input && typeof input === 'object' ? input : {};
    // Trimmed here, as send() trims, so whitespace-only input is reported as
    // missing instead of being sent and rejected by the server.
    for (const name of FIELDS) {
      form.elements[name].value = typeof values[name] === 'string' ? values[name].trim() : '';
    }
    const valid = validate();
    const errors = {};
    for (const name of FIELDS) {
      const field = form.elements[name];
      if (!field.validity.valid) {
        errors[name] = messageFor(field);
      } else if (field.maxLength > 0 && field.value.length > field.maxLength) {
        // maxlength is not enforced on values set from script.
        errors[name] = `Must be at most ${field.maxLength} characters.`;
        setFieldError(field, errors[name]);
      }
    }
    if (!valid || Object.keys(errors).length > 0) {
      return { status: 'invalid', message: 'The message was not sent. Fix the listed fields and try again.', errors };
    }
    const result = await send();
    if (result === 'sent') {
      return { status: 'sent', message: 'Message sent. Burrows Applications will reply to the email address provided.' };
    }
    if (result === 'timeout') {
      return {
        status: 'failed',
        message: 'The security check on the page has not finished. Wait a few seconds, then try again.',
      };
    }
    if (result === 'unavailable') {
      return {
        status: 'failed',
        message: 'The security check on the page could not load. Email contact@burrowsapps.com instead.',
      };
    }
    return { status: 'failed', message: 'The message could not be sent. Email contact@burrowsapps.com instead.' };
  };

  try {
    const modelContext = document.modelContext || navigator.modelContext;
    if (modelContext && typeof modelContext.registerTool === 'function') {
      const registration = modelContext.registerTool({
        name: 'send_contact_message',
        title: 'Send a message to Burrows Applications',
        description: 'Send a message to Burrows Applications, a mobile and web app development company, '
          + 'through the contact form on this page. Use it for project inquiries. The message is emailed '
          + 'to the owner, who replies to the email address provided. Before calling, show the user the exact '
          + 'name, email, and message and get their confirmation.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: "The sender's name.", minLength: 1, maxLength: 200 },
            email: { type: 'string', format: 'email', description: 'Email address the reply should go to.', maxLength: 254 },
            message: { type: 'string', description: 'What the sender wants to discuss, such as the project and timeline.', minLength: 1, maxLength: 5000 },
          },
          required: ['name', 'email', 'message'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
        execute: (input) => runTool(input),
      });
      // Current spec: registerTool returns a Promise. Older builds return undefined.
      if (registration && typeof registration.catch === 'function') registration.catch(() => {});
    }
  } catch {
    // An agent API must never break the page for people.
  }
})();
