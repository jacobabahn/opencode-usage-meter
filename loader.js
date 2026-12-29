// One place for the host's asynchronous calls and the load/retry bookkeeping around them. A host call that throws
// becomes a failure answer instead of escaping, so callers keep their error reason and always finish loading.

const Loader = {};

function failed() {
  return { ok: false, status: 0, error: "request" };
}

async function guard(call) {
  try {
    const res = await call();
    return res && typeof res === "object" ? res : failed();
  } catch {
    // The host gives no reason a caller could act on: every throw reads as a failed request.
    return failed();
  }
}

// The only calls to the host's three async methods live here; everywhere else goes through these wrappers.
Loader.request = function request(server, method, path, body) {
  return guard(() => server.RequestAsync(method, path, body));
};

Loader.run = function run(process, spec) {
  return guard(() => process.RunAsync(spec));
};

Loader.fetch = function fetch(http, spec) {
  return guard(() => http.FetchAsync(spec));
};

const DEFAULT_RETRY_MS = 5_000;

// A read-once resource for renders: last value, in-flight flag, failure flag, last attempt time and generation.
// Stale answers are dropped after reset or a newer read, and a failure waits before the next try instead of retrying
// on every redraw.
Loader.resource = function resource(options) {
  const opts = options ?? {};
  const ttl = opts.ttl ?? 0;
  const retry = opts.retry ?? DEFAULT_RETRY_MS;
  const now = opts.now ?? (() => Date.now());
  const disposed = opts.isDisposed ?? (() => false);
  const onChange = opts.onChange ?? (() => {});
  const state = { value: undefined, loading: false, failed: false, at: 0, gen: 0 };

  state.reset = function reset() {
    state.gen += 1;
    state.value = undefined;
    state.loading = false;
    state.failed = false;
    state.at = 0;
  };

  function reload(read) {
    state.gen += 1;
    const gen = state.gen;
    state.loading = true;
    // A render has no task of its own to run the host's async calls in.
    task.spawn(async () => {
      let value;
      try {
        value = await read();
      } catch {
        // Same as an answer without a value: `failed` below, and the next try waits.
      }
      const ok = value !== undefined;
      // A newer read (or a reset) owns the loading flag now.
      if (gen !== state.gen) {
        return;
      }
      if (disposed()) {
        state.loading = false;
        return;
      }
      state.loading = false;
      state.at = now();
      if (ok) {
        state.value = value;
        state.failed = false;
      } else {
        state.failed = true;
      }
      onChange();
    });
  }

  // Called from a render: starts a read when there is none, it is old or the wait after a failure is over.
  state.want = function want(read) {
    if (state.loading || disposed()) {
      return;
    }
    if (state.at !== 0) {
      const wait = state.failed ? retry : ttl;
      if (now() - state.at < wait) {
        return;
      }
    }
    reload(read);
  };

  return state;
};

module.exports = Loader;
