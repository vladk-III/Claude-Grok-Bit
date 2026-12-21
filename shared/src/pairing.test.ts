import assert from "node:assert/strict";
import { test } from "node:test";
import { decodePairing, encodePairing, latencyRating, tokenOverheadMs } from "./pairing";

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
