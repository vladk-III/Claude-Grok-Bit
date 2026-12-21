import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeAnyPairing,
  decodePairing,
  decodeWifiPairing,
  encodePairing,
  encodeWifiPairing,
  latencyRating,
  tokenOverheadMs,
  typedWifiPairing,
} from "./pairing";

test("pairing: QR payload round-trips; typed code expands to the network name", () => {
  const info = { name: "DIRECT-cb-Crewbit-ABCD", passphrase: "k3m9x2p7qa", host: "192.168.49.1" };
  assert.deepEqual(decodePairing(encodePairing(info)), info);
  assert.deepEqual(decodePairing(" abcd - K3M9X2P7QA "), { name: "DIRECT-cb-Crewbit-ABCD", passphrase: "k3m9x2p7qa" });
});

test("pairing: rejects things that aren't Crewbit pairings", () => {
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
  assert.equal(tokenOverheadMs([4, 6, null]), 20);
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
