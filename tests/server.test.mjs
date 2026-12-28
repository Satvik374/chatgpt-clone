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
    env: { ...process.env, PORT: String(port), OPENAI_API_KEY: "", OPENAI_REQUIRE_KEY: "false" },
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
    assert.equal(escape.statusCode, 403);
  } finally {
    child.kill();
  }
});
