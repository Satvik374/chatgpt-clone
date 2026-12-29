import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("../server.mjs", import.meta.url));

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function request(base, path) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${path}`, { method: "GET" }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolve({ statusCode: res.statusCode, body: Buffer.concat(chunks).toString("utf8") })
      );
    });
    req.on("error", reject);
    req.end();
  });
}

async function startServer() {
  const port = await freePort();
  const child = spawn(process.execPath, [serverPath], {
    env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "", OPENAI_REQUIRE_KEY: "false", OPENAI_BASE_URL: "http://127.0.0.1:9/v1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString();
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`server exited early with code ${child.exitCode}: ${stderr}`);
    }
    try {
      const res = await request(base, "/api/config");
      if (res.statusCode === 200) return { child, base };
    } catch (err) {
      /* server is not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  child.kill();
  throw new Error(`server did not start in time: ${stderr}`);
}

test("static pages, auth aliases and config still respond", async () => {
  const { child, base } = await startServer();
  try {
    const home = await request(base, "/");
    assert.equal(home.statusCode, 200);
    assert.match(home.body, /<html/i);

    const login = await request(base, "/auth/login");
    assert.equal(login.statusCode, 200);

    const config = await request(base, "/api/config");
    assert.equal(config.statusCode, 200);
    assert.equal(JSON.parse(config.body).configured, true);
  } finally {
    child.kill();
  }
});

test("a malformed percent-encoded path gets 400 and does not stop the server", async () => {
  const { child, base } = await startServer();
  try {
    const bad = await request(base, "/%E0%A4%A");
    assert.equal(bad.statusCode, 400);

    const config = await request(base, "/api/config");
    assert.equal(config.statusCode, 200);
    assert.equal(child.exitCode, null);
  } finally {
    child.kill();
  }
});

test("path traversal attempts stay blocked", async () => {
  const { child, base } = await startServer();
  try {
    const escape = await request(base, "/..%2fserver.mjs");
    /* The static allowlist answers 404 for anything not public, traversal included. */
    assert.equal(escape.statusCode, 404);
  } finally {
    child.kill();
  }
});

function requestWith(base, path, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${path}`, { method, headers }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () =>
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString("utf8"),
        })
      );
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

test("project files outside the public allowlist are never served", async () => {
  const { child, base } = await startServer();
  try {
    for (const path of [
      "/.env",
      "/.env.example",
      "/.gitignore",
      "/server.mjs",
      "/worker.js",
      "/README.md",
      "/deploy.json",
      "/tests/server.test.mjs",
      "/clones/chatgpt/DESIGN.md",
      "/js/%2e%2e/server.mjs",
      "/css/%2e%2e/.env",
      "/data/images/anything.png",
    ]) {
      const res = await request(base, path);
      assert.equal(res.statusCode, 404, `${path} should not be served`);
      assert.doesNotMatch(res.body, /OPENAI_API_KEY/);
    }

    for (const path of ["/index.html", "/app.html", "/auth.html", "/css/app.css", "/js/app.js", "/assets/mark.svg"]) {
      const res = await requestWith(base, path);
      assert.equal(res.statusCode, 200, `${path} should stay public`);
      assert.equal(res.headers["x-content-type-options"], "nosniff");
      assert.match(res.headers["content-security-policy"] || "", /script-src 'self'/);
    }
  } finally {
    child.kill();
  }
});

test("cross-site browsers cannot spend the provider key through the API", async () => {
  const { child, base } = await startServer();
  try {
    const payload = JSON.stringify({ messages: [{ role: "user", content: "hi" }] });
    const crossSite = await requestWith(base, "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: payload,
    });
    assert.equal(crossSite.statusCode, 403);

    const fetchSite = await requestWith(base, "/api/images", {
      method: "POST",
      headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
      body: JSON.stringify({ prompt: "a cat" }),
    });
    assert.equal(fetchSite.statusCode, 403);

    const crossConfig = await requestWith(base, "/api/config", {
      headers: { origin: "https://evil.example" },
    });
    assert.equal(crossConfig.statusCode, 403);

    /* Same-site requests pass the guard (the provider itself is unreachable in
       this sandbox, so a 502/503 here still proves the guard let it through). */
    const sameSite = await requestWith(base, "/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: payload,
    });
    assert.notEqual(sameSite.statusCode, 403);
  } finally {
    child.kill();
  }
});

test("config does not expose the provider base URL", async () => {
  const { child, base } = await startServer();
  try {
    const config = await request(base, "/api/config");
    assert.equal(config.statusCode, 200);
    const parsed = JSON.parse(config.body);
    assert.equal("baseUrl" in parsed, false);
    assert.equal(typeof parsed.provider, "string");
  } finally {
    child.kill();
  }
});
