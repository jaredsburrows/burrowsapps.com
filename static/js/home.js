(() => {
  'use strict';

  const form = document.getElementById('contact-form');
  if (!form) return;

  // The <form action>, which is also where the form posts without JavaScript.
  const ENDPOINT = form.action;
  const submit = document.getElementById('cf-submit');
  const status = document.getElementById('cf-status');

  const setStatus = (kind, html) => {
    status.className = `form-status${kind ? ` ${kind}` : ''}`;
    status.innerHTML = html;
  };

  const SENT = 'Message sent. I usually reply within one business day.';
  const NOT_SENT = 'Something went wrong. Email <a href="mailto:contact@burrowsapps.com">contact@burrowsapps.com</a> '
    + 'or reach out on <a href="https://linkedin.com/company/burrows-applications" target="_blank" rel="noopener">LinkedIn</a>.';

  // Without JavaScript, the contact Worker sends the visitor back to
  // /?sent=1#contact or /?error=1#contact. Show the result once.
  const showReturn = () => {
    const url = new URL(window.location.href);
    const failed = url.searchParams.get('error') === '1';
    if (!failed && url.searchParams.get('sent') !== '1') return;
    if (failed) setStatus('error', NOT_SENT);
    else setStatus('ok', SENT);
    url.searchParams.delete('error');
    url.searchParams.delete('sent');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    // Wait for load: until then the browser scrolls back to #contact.
    window.addEventListener('load', () => status.scrollIntoView({ block: 'center' }), { once: true });
  };
  showReturn();

  // Show our own errors instead of the browser's bubbles.
  form.noValidate = true;

  const FIELDS = ['name', 'email', 'message'];

  // The optional selects and their labels in the message.
  const PROMPTS = { projectType: 'Project type', platform: 'Platform', timeline: 'Timeline' };
  const choicesOf = (name) => [...form.elements[name].options].map(({ value }) => value).filter(Boolean);

  // The contact Worker accepts only name, email, and message, so the choices go
  // at the top of the message. maxlength leaves room for them.
  const composeMessage = () => {
    const chosen = Object.entries(PROMPTS)
      .filter(([name]) => form.elements[name].value)
      .map(([name, label]) => `${label}: ${form.elements[name].value}\n`);
    const message = form.elements.message.value.trim();
    return chosen.length > 0 ? `${chosen.join('')}\n${message}` : message;
  };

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

  const problemWith = (input) => {
    if (!input.validity.valid) return messageFor(input);
    // maxlength is not enforced on values set from script.
    if (input.maxLength > 0 && input.value.length > input.maxLength) return `Must be at most ${input.maxLength} characters.`;
    return '';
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
      const message = problemWith(input);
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

  // Also keeps the WebMCP tool from replacing a message that is being sent.
  let sending = false;

  // Cloudflare Turnstile. Its script is large, so it loads only when the visitor
  // nears or touches the form. Tokens are single-use, so the widget is reset after
  // every send.
  const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  const TURNSTILE_WIDGET = '#cf-turnstile';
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

  // Sends that are waiting for a token.
  const tokenWakers = new Set();

  let turnstileRendered = false;
  const renderTurnstile = () => {
    if (turnstileRendered) return true;
    const container = document.getElementById('cf-turnstile');
    if (!container || !window.turnstile || typeof window.turnstile.render !== 'function') return false;
    // The flexible size needs at least 300px.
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

  // Resolves to whether the widget rendered. A failed load can be tried again.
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

  // Without a token, reason is 'unavailable' (could not load) or 'timeout'.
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

  // These stay attached, so they also retry a failed load.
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

  // Called only when the visitor submits, never by the WebMCP tool.
  const send = async () => {
    sending = true;
    submit.disabled = true;
    submit.textContent = 'Sending…';
    setStatus('', '');

    // Read now, in case the form changes while waiting for the token.
    const values = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      message: composeMessage(),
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
        return;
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
      setStatus('ok', SENT);
    } else {
      setStatus('error', NOT_SENT);
    }
    submit.disabled = false;
    submit.textContent = 'Send message';
    sending = false;
  };

  // `required` accepts a value of only spaces, so trim before checking.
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

  // WebMCP (https://webmachinelearning.github.io/webmcp/): a browser agent can fill
  // in this form, but only the visitor can send it. Older Chrome builds use
  // navigator.modelContext.
  const runTool = async (input) => {
    if (sending) {
      return { status: 'busy', message: 'Another message is being sent. Wait for it to finish, then try again.' };
    }
    const values = input && typeof input === 'object' ? input : {};
    const accepted = {};
    const errors = {};
    // Check copies first, so a bad call leaves the visitor's text alone.
    for (const name of FIELDS) {
      const copy = form.elements[name].cloneNode();
      copy.value = typeof values[name] === 'string' ? values[name].trim() : '';
      accepted[name] = copy.value;
      const problem = problemWith(copy);
      if (problem) errors[name] = problem;
    }
    for (const name of Object.keys(PROMPTS)) {
      const value = values[name] ?? '';
      accepted[name] = value;
      if (value !== '' && !choicesOf(name).includes(value)) {
        errors[name] = `Leave it out, or use one of: ${choicesOf(name).join('; ')}.`;
      }
    }
    if (Object.keys(errors).length > 0) {
      return { status: 'invalid', message: 'The form is not ready to send. Fix the listed fields and try again.', errors };
    }
    for (const [name, value] of Object.entries(accepted)) form.elements[name].value = value;
    for (const name of FIELDS) setFieldError(form.elements[name], '');
    // Filling in fields from a script fires no events, so start the check here.
    startTurnstile();
    setStatus('', 'Your assistant filled in this form. Nothing has been sent yet. Review it, then press "Send message".');
    // The status is the last line, so this keeps the form and button in view.
    status.scrollIntoView({ block: 'end' });
    return {
      status: 'awaiting_confirmation',
      message: 'The form is filled in, but nothing has been sent. Ask the user to review it on the page and press '
        + '"Send message". Only the user can send it, and the page shows them the result.',
    };
  };

  try {
    const modelContext = document.modelContext || navigator.modelContext;
    if (modelContext && typeof modelContext.registerTool === 'function') {
      const registration = modelContext.registerTool({
        name: 'send_contact_message',
        title: 'Prepare a message to Burrows Applications',
        description: 'Prepare a message to Burrows Applications, a mobile and web app development company, '
          + 'in the contact form on this page. Use it for project inquiries. This tool fills in the form and '
          + 'does not send it: the user confirms the name, email, and message by pressing "Send message" on the '
          + 'page. The message is then emailed to the owner, who replies to the email address provided.',
        inputSchema: {
          type: 'object',
          properties: {
            name: { type: 'string', description: "The sender's name.", minLength: 1, maxLength: 200 },
            email: { type: 'string', format: 'email', description: 'Email address the reply should go to.', maxLength: 254 },
            message: { type: 'string', description: 'What the sender wants to discuss, such as the project and its goals.', minLength: 1, maxLength: form.elements.message.maxLength },
            projectType: { type: 'string', description: 'Optional. The kind of work.', enum: choicesOf('projectType') },
            platform: { type: 'string', description: 'Optional. The platform the work is for.', enum: choicesOf('platform') },
            timeline: { type: 'string', description: 'Optional. When the work is needed.', enum: choicesOf('timeline') },
          },
          required: ['name', 'email', 'message'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
        execute: (input) => runTool(input),
      });
      // Older builds return undefined instead of a Promise.
      if (registration && typeof registration.catch === 'function') registration.catch(() => {});
    }
  } catch {
    // The form must work even if this API fails.
  }
})();
