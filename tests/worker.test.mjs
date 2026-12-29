import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker.js";

const env = {
  OPENAI_API_KEY: "test-key",
  ASSETS: { fetch: async () => new Response("asset", { status: 200 }) },
};

function post(path, headers = {}) {
  return new Request(`https://clone.example${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ messages: [{ role: "user", content: "hi" }], prompt: "a cat" }),
  });
}

test("worker rejects cross-site and origin-less API spends", async () => {
  const crossSite = await worker.fetch(post("/api/chat", { origin: "https://evil.example" }), env);
  assert.equal(crossSite.status, 403);

  const noOrigin = await worker.fetch(post("/api/images"), env);
  assert.equal(noOrigin.status, 403);

  const fetchSite = await worker.fetch(
    post("/api/chat", { origin: "https://clone.example", "sec-fetch-site": "cross-site" }),
    env
  );
  assert.equal(fetchSite.status, 403);
});

test("worker config answers same-site and rejects cross-site", async () => {
  const sameSite = await worker.fetch(
    new Request("https://clone.example/api/config", { headers: { referer: "https://clone.example/app.html" } }),
    env
  );
  assert.equal(sameSite.status, 200);
  const parsed = await sameSite.json();
  assert.equal("baseUrl" in parsed, false);

  const crossSite = await worker.fetch(
    new Request("https://clone.example/api/config", { headers: { origin: "https://evil.example" } }),
    env
  );
  assert.equal(crossSite.status, 403);
});
