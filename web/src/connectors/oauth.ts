// Shows a service's sign-in page in a pop-up window and waits for oauth.html to report back.
import type { FetchLike, OAuthDevice } from "@crewbit/shared";

export const browserFetch = ((url, init) => fetch(url, init)) as FetchLike;
export const redirectUrl = () => new URL("oauth.html", location.href.split("#")[0]).href;

const WAIT_MS = 10 * 60_000;

/**
 * Call it straight from a click, or the browser blocks the pop-up. The window opens
 * empty and gets its address once that is known; `done` closes it if it wasn't needed.
 * With `needed` false no window is opened.
 */
export function signInWindow(needed = true): { device: OAuthDevice; done(): void } {
  const popup = !needed ? null : window.open("", "_blank", "width=520,height=720");
  let used = false;
  let stop = () => {};
  const device: OAuthDevice = {
    fetch: browserFetch,
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
    sha256: async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
    redirect: redirectUrl(),
    statePrefix: "web",
    authorize(url, state) {
      if (!popup) return Promise.reject(new Error("The browser blocked the sign-in window. Allow pop-ups for this site, then try again."));
      return new Promise((resolve, reject) => {
        const channel = new BroadcastChannel("crewbit-oauth");
        const timer = setTimeout(() => finish(() => reject(new Error("The sign-in took too long. Please try again."))), WAIT_MS);
        const finish = (then: () => void) => {
          clearTimeout(timer);
          channel.close();
          then();
        };
        stop = () => finish(() => reject(new Error("Sign-in was cancelled.")));
        channel.onmessage = (e: MessageEvent<string>) => {
          if (new URL(e.data.replace("#", "?")).searchParams.get("state") === state) finish(() => resolve(e.data));
        };
        used = true;
        popup.location.href = url;
      });
    },
  };
  return {
    device,
    done() {
      stop();
      if (!used) popup?.close();
    },
  };
}
