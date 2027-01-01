import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeAnyPairing,
  decodePairing,
  decodeWifiPairing,
  encodePairing,
  encodeWifiPairing,
  followMoved,
  helperInError,
  HelperHealth,
  latencyRating,
  tokenOverheadMs,
  tooBig,
  typedWifiPairing,
} from "./pairing";

test("pairing: QR payload round-trips; typed code expands to the network name", () => {
  const info = { name: "DIRECT-cb-Crewbit-ABCD", passphrase: "k3m9x2p7qa", host: "192.168.49.1" };
  assert.deepEqual(decodePairing(encodePairing(info)), info);
  assert.deepEqual(decodePairing(" abcd - K3M9X2P7QA "), { name: "DIRECT-cb-Crewbit-ABCD", passphrase: "k3m9x2p7qa" });
});

test("pairing: rejects things that aren't Thingkin pairings", () => {
  assert.equal(decodePairing("https://example.com"), null);
  assert.equal(decodePairing("crewbit-net:1?n=Home&p=12345678"), null); // not a Wi-Fi Direct name
  assert.equal(decodePairing("crewbit-net:1?n=DIRECT-xy&p=short"), null);
  assert.equal(decodePairing("crewbit-net:1?n=DIRECT-xy&p=longenough&h=evil.example"), null);
  assert.equal(decodePairing("AB-12345678"), null);
});

test("latency: ratings and per-token overhead", () => {
  assert.equal(latencyRating(3).label, "Excellent");
  assert.equal(latencyRating(30).tone, "ok");
  assert.equal(latencyRating(null).label, "Unreachable");
  assert.equal(tokenOverheadMs([4, 6, null]), 10);
});

test("pairing: same-Wi-Fi codes round-trip, scanned or typed, and bad ones are refused", () => {
  const wifi = { host: "192.168.1.20", token: "k3m9x2p7qa" };
  assert.deepEqual(decodeWifiPairing(encodeWifiPairing(wifi)), wifi);
  assert.deepEqual(decodeWifiPairing(` ${typedWifiPairing(wifi).toUpperCase()} `), wifi);
  assert.equal(decodeWifiPairing("crewbit-wifi:1?h=evil.example&t=k3m9x2p7qa"), null);
  assert.equal(decodeWifiPairing("crewbit-wifi:1?h=192.168.1.999&t=k3m9x2p7qa"), null);
  assert.equal(decodeWifiPairing("192.168.1.20-abc"), null);
});

test("pairing: one scanner tells both kinds of code apart", () => {
  const net = { name: "DIRECT-cb-Crewbit-ABCD", passphrase: "k3m9x2p7qa" };
  assert.deepEqual(decodeAnyPairing(encodePairing(net)), { kind: "private", info: { ...net, host: undefined } });
  assert.equal(decodeAnyPairing("192.168.1.20-k3m9x2p7qa")?.kind, "wifi");
  assert.equal(decodeAnyPairing("ABCD-k3m9x2p7qa")?.kind, "private");
  assert.equal(decodeAnyPairing("https://example.com"), null);
});

test("helpers are followed to a new address by id, never by name or guess", () => {
  const a = { host: "192.168.1.5", port: 50052, id: "aa", name: "Old phone" };
  const b = { host: "192.168.1.6", port: 50052, name: "Typed in" };
  assert.equal(followMoved([a, b], [{ host: "192.168.1.5", port: 50052, id: "aa" }]), null);
  assert.equal(followMoved([a, b], [{ host: "192.168.1.9", port: 50052, id: "zz" }, { host: "192.168.1.8", port: 1 }]), null);
  assert.deepEqual(followMoved([a, b], [{ host: "192.168.1.9", port: 50052, id: "aa" }]), [{ ...a, host: "192.168.1.9" }, b]);
});

test("a model that only fits with the helpers isn't tried without them", () => {
  assert.equal(tooBig(4.7e9, 8000), false);
  assert.equal(tooBig(8.5e9, 8000), true);
  assert.equal(tooBig(0, 8000), false);
});

test("helpers: leaving once is forgiven, leaving again and again isn't", () => {
  const min = 60_000;
  const h = new HelperHealth();
  h.failed("a", 0);
  assert.equal(h.resting("a", 1), false);
  h.failed("a", 5 * min);
  assert.equal(h.resting("a", 6 * min), true);
  assert.equal(h.resting("b", 6 * min), false);
  assert.equal(h.resting("a", 7 * min), false);
  for (let i = 0; i < 9; i++) h.failed("a", 8 * min);
  assert.equal(h.resting("a", 37 * min), true, "at most half an hour");
  assert.equal(h.resting("a", 38 * min), false);
  h.failed("a", 200 * min);
  assert.equal(h.resting("a", 200 * min), false, "an hour later it starts afresh");
  h.failed("b", 0, true);
  assert.equal(h.resting("b", min), true, "one that is busy sits out right away");
  h.forget();
  assert.equal(h.resting("b", min), false);
});

test("helpers: the engine's errors say who it was", () => {
  assert.deepEqual(helperInError("Cluster: the helper at 192.168.1.5:50052 didn't answer. It may be busy"), { endpoint: "192.168.1.5:50052", busy: true });
  assert.deepEqual(helperInError("Lost the connection to the helper at 10.0.0.2:50190 while loading the model"), { endpoint: "10.0.0.2:50190", busy: false });
  assert.equal(helperInError("Failed to load GGUF model"), null);
});
