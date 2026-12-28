// Hand-rolled stand-in for the parts of the DOM that static/js/home.js uses,
// so the browser script can run under node:vm without a dependency.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

export const HOME_JS = readFileSync(new URL("../../static/js/home.js", import.meta.url), "utf8");
export const ENDPOINT = "https://burrowsapps.com/api/contact";
// What the fake Turnstile widget puts in its hidden field until a test changes it.
export const TURNSTILE_TOKEN = "fake-turnstile-token";
export const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
// What the fake #cf-turnstile element carries in its data attributes.
export const TURNSTILE_DATA = { sitekey: "fake-sitekey", action: "contact", size: "flexible", appearance: "interaction-only" };

// The pattern attribute on #cf-email in index.html. Browsers anchor it and
// match the whole value.
const EMAIL_PATTERN = new RegExp("^(?:[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,})$", "v");
// A loose stand-in for the browser's type=email check.
const EMAIL_TYPE = /^[^@\s]+@[^@\s]+$/;

// The contact form's selects and message limit, as index.html has them.
const INDEX_HTML = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const SELECTS = Object.fromEntries(
  [...INDEX_HTML.matchAll(/<select id="[^"]+" name="([^"]+)">([\s\S]*?)<\/select>/g)].map(([, name, body]) => [
    name,
    [...body.matchAll(/<option(?: value="([^"]*)")?>([^<]*)<\/option>/g)].map(([, value, text]) => value ?? text),
  ]),
);
const MESSAGE_LIMIT = Number(INDEX_HTML.match(/<textarea id="cf-message"[^>]*maxlength="(\d+)"/)?.[1]);

type Listener = (event: unknown) => unknown;

export type FakeValidity = {
  valueMissing: boolean;
  typeMismatch: boolean;
  patternMismatch: boolean;
  valid: boolean;
};

export type FakeField = {
  id: string;
  name: string;
  value: string;
  placeholder: string;
  maxLength: number;
  validationMessage: string;
  invalid: boolean;
  attributes: Record<string, string>;
  focused: number;
  readonly validity: FakeValidity;
  addEventListener(type: string, listener: Listener): void;
  setAttribute(name: string, value: string): void;
  focus(): void;
  // A detached copy, as cloneNode() gives: the same checks, and a value of its own.
  cloneNode(): FakeField;
  closest(selector: string): { classList: { toggle(name: string, force: boolean): void } };
};

export type FakeSelect = { name: string; value: string; options: { value: string }[] };

// scrolls has the options of every scrollIntoView call, in order.
export type FakeElement = { id: string; textContent: string; innerHTML: string; className: string; disabled: boolean; scrolls: unknown[]; scrollIntoView(options: unknown): void };

export type FetchCall = { url: string; init: { method: string; headers: Record<string, string>; body: string }; fields: Record<string, string> };

export type FetchBehavior = "ok" | "not-ok" | "reject";

export type FakeDomOptions = {
  documentModelContext?: unknown;
  navigatorModelContext?: unknown;
  // false leaves window.turnstile undefined, as before api.js has loaded.
  turnstileLoaded?: boolean;
  // true is a page that has just loaded: window.turnstile is undefined and the
  // form has no cf-turnstile-response field until finishScriptLoad() and a render.
  lazy?: boolean;
  // false leaves window.IntersectionObserver undefined, as in an old browser.
  intersectionObserver?: boolean;
  // The page's address. Without it, the homepage with no query.
  url?: string;
  // true gives home.js a clock that only advance() moves.
  fakeTimers?: boolean;
};

export type FakeScript = { src: string; async: boolean };

export type FakeObserver = { options: { rootMargin?: string }; targets: unknown[]; disconnected: boolean };

export type TurnstileRender = { container: unknown; options: Record<string, unknown> };

export type FakeDom = {
  form: {
    action: string;
    noValidate: boolean;
    elements: Record<string, FakeField>;
    submitListeners: Listener[];
    resets: number;
  };
  fields: Record<"name" | "email" | "message" | "company", FakeField>;
  // The optional selects by name, with the choices from index.html.
  selects: Record<string, FakeSelect>;
  // The hidden field the Turnstile widget renders into the form.
  turnstileField: { name: string; value: string };
  // Containers passed to window.turnstile.reset, in call order.
  turnstileResets: unknown[];
  submit: FakeElement;
  status: FakeElement;
  errors: Record<string, FakeElement>;
  fetchCalls: FetchCall[];
  fetchBehavior: FetchBehavior;
  // When set, every fetch waits for this promise before it settles, so a test
  // can keep a send in flight.
  fetchGate: Promise<void> | null;
  // The page's address: history.replaceState changes it.
  readonly url: string;
  // The globals home.js runs with. A test may change context.window.turnstile
  // to stand for a broken script.
  context: { window: Record<string, unknown>; [name: string]: unknown };
  // Every listener the form was given, by event type.
  listeners: Record<string, Listener[]>;
  // One entry per window.IntersectionObserver that home.js created.
  observers: FakeObserver[];
  // The script elements in the document now: appended to head and not removed.
  scripts: FakeScript[];
  // How many script elements were ever appended.
  scriptsAppended: number;
  // The #cf-turnstile element. Its clientWidth is wide until a test sets it.
  turnstileContainer: { id: string; dataset: Record<string, string>; clientWidth: number };
  // Every call to window.turnstile.render, in order.
  turnstileRenders: TurnstileRender[];
  run(): void;
  submitForm(): Promise<void>;
  // The page finishes loading: fires the window's load event.
  finishPageLoad(): void;
  // Calls the form's listeners for an event type.
  fire(type: string): void;
  // Reports the observed elements as near the viewport.
  scrollNearForm(): void;
  // Reports whether the observed elements are near the viewport. A browser also
  // reports once, with false, when an element far from it is first observed.
  reportIntersection(isIntersecting: boolean): void;
  // The newest script loads: defines window.turnstile, then fires its load event.
  finishScriptLoad(): void;
  // The newest script fails: fires its error event.
  failScriptLoad(): void;
  // The widget passes the visitor: fills the hidden field, then calls the
  // callback of the last render.
  solveTurnstile(token?: string, options?: { fillField?: boolean }): void;
  // With fakeTimers, moves the clock and runs what comes due, in order.
  advance(ms: number): Promise<void>;
  // With fakeTimers, how many timers are set and have not run or been cleared.
  pendingTimers(): number;
};

const createField = (id: string, name: string, maxLength: number, kind: "text" | "email" | "hidden"): FakeField => {
  const required = kind !== "hidden";
  const field: FakeField = {
    id,
    name,
    value: "",
    placeholder: "",
    maxLength,
    validationMessage: "",
    invalid: false,
    attributes: {},
    focused: 0,
    get validity(): FakeValidity {
      const valueMissing = required && field.value === "";
      const typeMismatch = kind === "email" && field.value !== "" && !EMAIL_TYPE.test(field.value);
      const patternMismatch = kind === "email" && field.value !== "" && !EMAIL_PATTERN.test(field.value);
      return { valueMissing, typeMismatch, patternMismatch, valid: !valueMissing && !typeMismatch && !patternMismatch };
    },
    addEventListener() {},
    setAttribute(attribute, value) {
      field.attributes[attribute] = value;
    },
    focus() {
      field.focused += 1;
    },
    cloneNode() {
      const copy = createField(id, name, maxLength, kind);
      copy.value = field.value;
      return copy;
    },
    closest() {
      return {
        classList: {
          toggle(_name, force) {
            field.invalid = force;
          },
        },
      };
    },
  };
  return field;
};

// As in a browser, a value that is not one of the options leaves it empty.
const createSelect = (name: string, values: string[]): FakeSelect => {
  let selected = values[0];
  return {
    name,
    options: values.map((value) => ({ value })),
    get value() {
      return selected;
    },
    set value(value) {
      selected = values.includes(value) ? value : "";
    },
  };
};

const createElement = (id: string): FakeElement => {
  const scrolls: unknown[] = [];
  return { id, textContent: "", innerHTML: "", className: "", disabled: false, scrolls, scrollIntoView: (options) => void scrolls.push(options) };
};

// Lets every promise that can settle now do so.
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const createClock = () => {
  let now = 0;
  let lastId = 0;
  const timers = new Map<number, { due: number; callback: () => void }>();
  // The earliest timer due by a time; of two due together, the one set first.
  const nextDue = (limit: number): number | undefined => {
    let next: number | undefined;
    for (const [id, { due }] of timers) {
      if (due <= limit && (next === undefined || due < timers.get(next)!.due)) next = id;
    }
    return next;
  };
  return {
    setTimeout(callback: () => void, ms = 0): number {
      lastId += 1;
      timers.set(lastId, { due: now + ms, callback });
      return lastId;
    },
    clearTimeout(id: number): void {
      timers.delete(id);
    },
    pending: (): number => timers.size,
    async advance(ms: number): Promise<void> {
      const limit = now + ms;
      await settle();
      for (let id = nextDue(limit); id !== undefined; id = nextDue(limit)) {
        const { due, callback } = timers.get(id)!;
        timers.delete(id);
        now = due;
        callback();
        await settle();
      }
      now = limit;
    },
  };
};

export function createFakeDom(options: FakeDomOptions = {}): FakeDom {
  const fields = {
    name: createField("cf-name", "name", 200, "text"),
    email: createField("cf-email", "email", 254, "email"),
    message: createField("cf-message", "message", MESSAGE_LIMIT, "text"),
    company: createField("cf-company", "company", -1, "hidden"),
  };
  const selects = Object.fromEntries(Object.entries(SELECTS).map(([name, values]) => [name, createSelect(name, values)]));
  const submit = createElement("cf-submit");
  submit.textContent = "Send message";
  const status = createElement("cf-status");
  const errors: Record<string, FakeElement> = {
    "cf-name-error": createElement("cf-name-error"),
    "cf-email-error": createElement("cf-email-error"),
    "cf-message-error": createElement("cf-message-error"),
  };

  const turnstileField = { name: "cf-turnstile-response", value: options.lazy ? "" : TURNSTILE_TOKEN };

  const listeners: Record<string, Listener[]> = { submit: [] };

  const form = {
    action: ENDPOINT,
    noValidate: false,
    elements: { ...fields, ...selects, ...(options.lazy ? {} : { [turnstileField.name]: turnstileField }) } as unknown as Record<string, FakeField>,
    submitListeners: listeners.submit,
    resets: 0,
    ...fields,
    addEventListener(type: string, listener: Listener) {
      (listeners[type] ??= []).push(listener);
    },
    reset() {
      form.resets += 1;
      for (const field of Object.values(fields)) field.value = "";
      for (const select of Object.values(selects)) select.value = select.options[0].value;
    },
  };

  const turnstileContainer = { id: "cf-turnstile", dataset: { ...TURNSTILE_DATA }, clientWidth: 600 };

  const byId: Record<string, unknown> = {
    "cf-name": fields.name,
    "contact-form": form,
    "cf-submit": submit,
    "cf-status": status,
    "cf-turnstile": turnstileContainer,
    ...errors,
  };

  const scriptListeners = new Map<FakeScript, Record<string, Listener[]>>();
  const createScript = (tag: string) => {
    if (tag !== "script") throw new Error(`the fake DOM creates only script elements, not ${tag}`);
    const own: Record<string, Listener[]> = {};
    const script = {
      src: "",
      async: false,
      addEventListener(type: string, listener: Listener) {
        (own[type] ??= []).push(listener);
      },
      remove() {
        const index = dom.scripts.indexOf(script);
        if (index !== -1) dom.scripts.splice(index, 1);
      },
    };
    scriptListeners.set(script, own);
    return script;
  };
  const fireOnNewestScript = (type: string): void => {
    const script = dom.scripts.at(-1);
    if (!script) throw new Error(`no script is in the document to fire ${type} on`);
    for (const listener of scriptListeners.get(script)?.[type] ?? []) listener({ type });
  };

  const observerCallbacks = new Map<FakeObserver, (entries: unknown[]) => void>();
  class RecordingObserver {
    #record: FakeObserver;
    constructor(callback: (entries: unknown[]) => void, observerOptions: FakeObserver["options"] = {}) {
      this.#record = { options: observerOptions, targets: [], disconnected: false };
      observerCallbacks.set(this.#record, callback);
      dom.observers.push(this.#record);
    }
    observe(target: unknown): void {
      this.#record.targets.push(target);
    }
    disconnect(): void {
      this.#record.disconnected = true;
    }
  }

  const turnstile = {
    // A reset throws the used token away and the managed widget solves a
    // new one straight after; the fake does both at once.
    reset(container: unknown) {
      dom.turnstileResets.push(container);
      turnstileField.value = `${TURNSTILE_TOKEN}-${dom.turnstileResets.length}`;
    },
    render(container: unknown, renderOptions: Record<string, unknown>) {
      dom.turnstileRenders.push({ container, options: renderOptions });
      form.elements[turnstileField.name] ??= turnstileField as unknown as FakeField;
      return "fake-widget";
    },
  };

  const document: Record<string, unknown> = {
    getElementById: (id: string) => byId[id] ?? null,
    createElement: createScript,
    head: {
      appendChild(script: FakeScript) {
        dom.scripts.push(script);
        dom.scriptsAppended += 1;
        return script;
      },
    },
  };
  if ("documentModelContext" in options) document.modelContext = options.documentModelContext;
  const navigator: Record<string, unknown> = {};
  if ("navigatorModelContext" in options) navigator.modelContext = options.navigatorModelContext;
  const fetch = async (url: string, init: FetchCall["init"]) => {
    dom.fetchCalls.push({
      url,
      init,
      fields: { name: fields.name.value, email: fields.email.value, message: fields.message.value },
    });
    if (dom.fetchGate) await dom.fetchGate;
    if (dom.fetchBehavior === "reject") throw new TypeError("Failed to fetch");
    return { ok: dom.fetchBehavior === "ok" };
  };
  let url = options.url ?? "https://burrowsapps.com/";
  const loadListeners: Listener[] = [];
  const window: Record<string, unknown> = {
    addEventListener(type: string, listener: Listener) {
      if (type === "load") loadListeners.push(listener);
    },
    location: {
      get href() {
        return url;
      },
    },
    history: {
      state: null,
      replaceState(_state: unknown, _title: string, next: string) {
        url = new URL(next, url).href;
      },
    },
  };
  if (options.turnstileLoaded !== false && !options.lazy) window.turnstile = turnstile;
  if (options.intersectionObserver !== false) window.IntersectionObserver = RecordingObserver;
  const clock = options.fakeTimers ? createClock() : null;

  const dom: FakeDom = {
    form,
    fields,
    selects,
    submit,
    status,
    errors,
    turnstileField,
    turnstileResets: [],
    fetchCalls: [],
    fetchBehavior: "ok",
    fetchGate: null,
    get url() {
      return url;
    },
    context: {
      URL,
      window,
      document,
      navigator,
      fetch,
      AbortController,
      setTimeout: clock ? clock.setTimeout : setTimeout,
      clearTimeout: clock ? clock.clearTimeout : clearTimeout,
    },
    listeners,
    observers: [],
    scripts: [],
    scriptsAppended: 0,
    turnstileContainer,
    turnstileRenders: [],
    run() {
      runInNewContext(HOME_JS, dom.context);
    },
    async submitForm() {
      for (const listener of form.submitListeners) await listener({ preventDefault() {} });
    },
    finishPageLoad() {
      for (const listener of loadListeners) listener({ type: "load" });
    },
    fire(type) {
      for (const listener of listeners[type] ?? []) listener({ type, preventDefault() {} });
    },
    scrollNearForm() {
      dom.reportIntersection(true);
    },
    reportIntersection(isIntersecting) {
      for (const observer of dom.observers) {
        if (observer.disconnected) continue;
        observerCallbacks.get(observer)?.(observer.targets.map((target) => ({ isIntersecting, target })));
      }
    },
    finishScriptLoad() {
      window.turnstile ??= turnstile;
      fireOnNewestScript("load");
    },
    failScriptLoad() {
      fireOnNewestScript("error");
    },
    solveTurnstile(token = TURNSTILE_TOKEN, { fillField = true } = {}) {
      if (fillField) turnstileField.value = token;
      const callback = dom.turnstileRenders.at(-1)?.options.callback;
      if (typeof callback === "function") callback(token);
    },
    async advance(ms) {
      if (!clock) throw new Error("advance() needs { fakeTimers: true }");
      await clock.advance(ms);
    },
    pendingTimers() {
      if (!clock) throw new Error("pendingTimers() needs { fakeTimers: true }");
      return clock.pending();
    },
  };
  return dom;
}

// Values from the vm context carry another realm's prototypes; a JSON round
// trip makes them comparable with assert.deepEqual.
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
