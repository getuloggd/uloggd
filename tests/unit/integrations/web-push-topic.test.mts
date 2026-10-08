import assert from "node:assert/strict";
import test from "node:test";
import { pushTopic } from "../../../src/integrations/web-push/topic";

test("a notification id becomes a 32-character topic", () => {
  const topic = pushTopic("3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b");
  assert.equal(topic, "3f2b8c1e9a4d4e6f8b7a1c2d3e4f5a6b");
  assert.equal(topic?.length, 32);
});

test("the same notification always gets the same topic", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  assert.equal(pushTopic(id), pushTopic(id));
});

test("anything that cannot be a topic gives none", () => {
  assert.equal(pushTopic(""), undefined);
  assert.equal(pushTopic("x".repeat(33)), undefined);
  assert.equal(pushTopic("has spaces"), undefined);
});
