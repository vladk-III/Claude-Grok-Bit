/** For tests: sets the clock to `now` and lets it run on, as some steps look at it themselves. */
export function setClock(now: Date) {
  const Real = Date;
  const ahead = now.getTime() - Real.now();
  globalThis.Date = new Proxy(Real, {
    construct: (_, args: []) => (args.length ? new Real(...args) : new Real(Real.now() + ahead)),
    get: (target, key) => (key === "now" ? () => Real.now() + ahead : Reflect.get(target, key)),
  });
}
