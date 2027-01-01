import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { allowedLinkedOrigin, linkedBrokerConfigFromEnv, parseApprovedPairs } from "./config.mjs";

const env = {
  ALMA_WHATSAPP_LINKED_ENABLED: "true",
  ALMA_WHATSAPP_LINKED_AUTHORIZATION_REF: "synthetic approval",
  ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: JSON.stringify([
    {
      business: "+33123456789",
      recipient: "+33612345678",
      userId: "user-a",
      spaceId: "space-a",
    },
  ]),
  ALMA_WHATSAPP_LINKED_GATEWAY_TOKEN: "a".repeat(32),
  ALMA_WHATSAPP_LINKED_WEBHOOK_SECRET: "b".repeat(32),
  ALMA_WHATSAPP_LINKED_STORAGE_KEY: randomBytes(32).toString("base64"),
  ALMA_WHATSAPP_LINKED_STORAGE_DIR: "/tmp/alma-wa-config",
  ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN: "https://api.example.test",
};

test("broker starts without a privacy gateway", () => {
  const config = linkedBrokerConfigFromEnv({
    ...env,
    PRIVACY_GATEWAY_REQUIRED: "false",
  });
  assert.equal(config.origin.origin, "https://api.example.test");
  assert.equal(config.bind, "127.0.0.1");
});

test("broker still starts when a privacy gateway is required", () => {
  const config = linkedBrokerConfigFromEnv({
    ...env,
    PRIVACY_GATEWAY_REQUIRED: "true",
    PRIVACY_GATEWAY_URL: "http://privacy",
    PRIVACY_GATEWAY_TOKEN: "synthetic",
  });
  assert.equal(config.pairs.size, 1);
});

test("broker accepts a private Compose callback origin", () => {
  const config = linkedBrokerConfigFromEnv({
    ...env,
    ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN: "http://api:3100",
    ALMA_WHATSAPP_LINKED_BIND: "0.0.0.0",
  });
  assert.equal(config.origin.origin, "http://api:3100");
  assert.equal(config.bind, "0.0.0.0");
});

test("approved pairs are an optional override when the API approves pairs from the database", () => {
  const config = linkedBrokerConfigFromEnv({ ...env, ALMA_WHATSAPP_LINKED_APPROVED_PAIRS: "[]" });
  assert.equal(config.pairs.size, 0);
});

test("broker refuses a public HTTP callback origin", () => {
  assert.equal(allowedLinkedOrigin("http://example.test"), null);
  assert.throws(() =>
    linkedBrokerConfigFromEnv({
      ...env,
      ALMA_WHATSAPP_LINKED_CALLBACK_ORIGIN: "http://example.test",
    }),
  );
});

test("broker accepts Dominican Republic numbers as business or recipient", () => {
  for (const phone of ["+18095550111", "+18295550111", "+18495550111"]) {
    for (const pair of [
      { business: phone, recipient: "+33612345678", userId: "user-a", spaceId: "space-a" },
      { business: "+33123456789", recipient: phone, userId: "user-a", spaceId: "space-a" },
    ]) {
      assert.equal(parseApprovedPairs(JSON.stringify([pair])).size, 1);
    }
  }
});

test("broker accepts an all-contacts approved pair", () => {
  assert.equal(
    parseApprovedPairs(
      JSON.stringify([
        { business: "+33627993951", recipient: "*", userId: "user-a", spaceId: "space-a" },
      ]),
    ).size,
    1,
  );
});

test("broker rejects non-eligible +1 area codes", () => {
  for (const pair of [
    { business: "+12125550111", recipient: "+33612345678", userId: "user-a", spaceId: "space-a" },
    { business: "+33123456789", recipient: "+12125550111", userId: "user-a", spaceId: "space-a" },
  ]) {
    assert.throws(() => parseApprovedPairs(JSON.stringify([pair])));
  }
});
