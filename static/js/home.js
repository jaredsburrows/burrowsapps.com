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

  const SENT = 'Message sent. I usually reply within one business day.';
  const NOT_SENT = 'Something went wrong. Email <a href="mailto:contact@burrowsapps.com">contact@burrowsapps.com</a> '
    + 'or reach out on <a href="https://linkedin.com/company/burrows-applications" target="_blank" rel="noopener">LinkedIn</a>.';

  // A form posted before this script ran comes back from the contact Worker as
  // /?sent=1#contact or /?error=1#contact. Say how it went, then drop the
  // parameter so that a reload or a shared link does not say it again.
  const showReturn = () => {
    const url = new URL(window.location.href);
    const failed = url.searchParams.get('error') === '1';
    if (!failed && url.searchParams.get('sent') !== '1') return;
    if (failed) setStatus('error', NOT_SENT);
    else setStatus('ok', SENT);
    url.searchParams.delete('error');
    url.searchParams.delete('sent');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    // #contact is the top of the section; on a phone the status is below the fold.
    // Until the page has loaded, the browser scrolls back to #contact.
    window.addEventListener('load', () => status.scrollIntoView({ block: 'center' }), { once: true });
  };
  showReturn();

  // Inline per-field errors — JS takes over from the native bubbles;
  // without JS the `required` attributes still guard the POST fallback.
  form.noValidate = true;

  const FIELDS = ['name', 'email', 'message'];

  // The optional selects, with the label each choice gets in the message.
  const PROMPTS = { projectType: 'Project type', platform: 'Platform', timeline: 'Timeline' };
  const choicesOf = (name) => [...form.elements[name].options].map(({ value }) => value).filter(Boolean);

  // Puts the choices above the message, one per line, since the contact Worker
  // accepts only a name, an email, and a message. It refuses a message over
  // 5,000 characters; the message box's maxlength leaves room for these lines.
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

  // What is wrong with a field's value, or ''.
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

  // Set while a send is in flight. The disabled button stops a second submit;
  // this also stops the WebMCP tool from replacing the message being sent.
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

  // Called only by the submit handler below, never by the WebMCP tool.
  const send = async () => {
    sending = true;
    submit.disabled = true;
    submit.textContent = 'Sending…';
    setStatus('', '');

    // Read before the wait below, so what goes out is what was checked and
    // submitted, not what the form was changed to in the meantime.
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
  // the visitor's browser fill in this form as a tool. The tool never sends:
  // only the visitor's own submit does. Does nothing where the API is absent.
  // document.modelContext is the current entry point; older Chrome builds used
  // navigator.modelContext.
  const runTool = async (input) => {
    // Checked before the fields are filled, so a second call cannot overwrite
    // the message that is being sent.
    if (sending) {
      return { status: 'busy', message: 'Another message is being sent. Wait for it to finish, then try again.' };
    }
    const values = input && typeof input === 'object' ? input : {};
    const accepted = {};
    const errors = {};
    // Everything is checked before the form is touched, so a call with a mistake
    // leaves what the visitor wrote as it was. The fields are checked on copies,
    // which have the same limits. Trimmed here, as a submit trims, so
    // whitespace-only input is reported as missing to the agent and not later to
    // the visitor.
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
    // Errors of the draft that was there do not describe this one.
    for (const name of FIELDS) setFieldError(form.elements[name], '');
    // Filling the fields from script fires none of the form's events, so the
    // security check is started here to be ready for the visitor's click.
    startTurnstile();
    setStatus('', 'Your assistant filled in this form. Nothing has been sent yet. Review it, then press "Send message".');
    // The status is the form's last line, under the button. At the bottom of the
    // screen it keeps the button and as much of the form as fits in view.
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
      // Current spec: registerTool returns a Promise. Older builds return undefined.
      if (registration && typeof registration.catch === 'function') registration.catch(() => {});
    }
  } catch {
    // An agent API must never break the page for people.
  }
})();
