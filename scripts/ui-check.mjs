// Opens the app in its own window, takes a screenshot, prints page errors and closes it again.
// The user's settings are replaced in memory, so choices made here are never saved.
//
//   npm run ui-check -- [--out file.png] [--size 1280x820] [--settings '{"item":"…"}'] [--eval js]…
//
// Each --eval runs in the page, in order, and prints its result. Needs a debug build
// (`cargo build` in src-tauri); starts Vite when it is not running.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: args } = parseArgs({
  options: {
    out: { type: "string", default: join(tmpdir(), "witcher3-crafting.png") },
    size: { type: "string", default: "1280x820" },
    settings: { type: "string", default: "{}" },
    eval: { type: "string", multiple: true, default: [] },
  },
});
const settings = JSON.parse(args.settings);
const [width, height] = args.size.split("x").map(Number);

const PORT = 9333;
const DEV = "http://localhost:1420";
const root = join(import.meta.dirname, "..");
const exe = join(root, "src-tauri/target/debug/witcher3-crafting.exe");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const isUp = (url) =>
  fetch(url).then(
    () => true,
    () => false,
  );
async function until(what, test) {
  for (let i = 0; i < 80; i++) {
    const result = await test();
    if (result) return result;
    await sleep(250);
  }
  throw new Error(`timed out waiting for ${what}`);
}

const children = [];
const profile = mkdtempSync(join(tmpdir(), "witcher3-crafting-"));

async function main() {
  if (!existsSync(exe)) throw new Error("no debug build, run `cargo build` in src-tauri first");
  if (await isUp(`http://127.0.0.1:${PORT}/json`)) throw new Error(`port ${PORT} is in use`);
  if (!(await isUp(DEV))) {
    const vite = join(root, "node_modules/vite/bin/vite.js");
    children.push(spawn(process.execPath, [vite], { cwd: root, stdio: "ignore" }));
    await until("Vite", () => isUp(DEV));
  }
  children.push(
    spawn(exe, {
      stdio: "ignore",
      env: {
        ...process.env,
        WEBVIEW2_USER_DATA_FOLDER: profile,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`,
      },
    }),
  );

  const target = await until("the window", async () => {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      return pages.find((p) => p.type === "page" && p.url.startsWith(DEV));
    } catch {
      return null;
    }
  });
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => (socket.onopen = resolve));
  const waiting = new Map();
  const errors = [];
  let id = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const { result } = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.exception?.description ?? "evaluation failed");
    return result.result.value;
  };

  const body = await mockedSettings();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    } else if (message.method === "Fetch.requestPaused") {
      send("Fetch.fulfillRequest", {
        requestId: message.params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "text/javascript" }],
        body: Buffer.from(body).toString("base64"),
      });
    } else if (message.method === "Runtime.exceptionThrown") {
      const { exceptionDetails: e } = message.params;
      errors.push(e.exception?.description ?? e.text);
    } else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      errors.push(message.params.args.map((a) => a.value ?? a.description).join(" "));
    }
  };

  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/src/lib/settings.ts*" }] });
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1.5,
    mobile: false,
  });
  await send("Page.reload");
  await until("the mocked settings", () => evaluate("window.__mocked === true"));
  await send("Runtime.enable");
  await until("the tree", () => evaluate("!!document.querySelector('.tree .row')"));
  if (settings.useInventory !== false)
    await until("the inventory", () => evaluate("!!document.querySelector('.inventory .muted')"));
  await sleep(400);

  for (const expression of args.eval) {
    const value = await evaluate(expression);
    if (value !== undefined) console.log(value);
    await sleep(250);
  }
  const shot = await send("Page.captureScreenshot");
  writeFileSync(args.out, Buffer.from(shot.result.data, "base64"));
  console.log(`screenshot: ${args.out}`);
  console.log(errors.length ? `page errors:\n${errors.join("\n")}` : "no page errors");
  if (errors.length) process.exitCode = 1;
}

/** The app's own settings module with its file store swapped for a variable. */
async function mockedSettings() {
  const source = await (await fetch(`${DEV}/src/lib/settings.ts`)).text();
  const store = `window.__mocked = true;
let saved = ${JSON.stringify(settings)};
const store = Promise.resolve({ get: async () => saved, set: async (_, s) => { saved = s; } });`;
  const body = source
    .replace(/^import .*plugin-store.*$/m, "")
    .replace(/const store = load\([^;]*;/, () => store)
    .replace(/\/\/# sourceMappingURL.*/, "");
  if (body.includes("plugin-store") || !body.includes("__mocked"))
    throw new Error("could not mock src/lib/settings.ts, stopping to protect the user's settings");
  return body;
}

try {
  await main();
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  children.reverse().forEach((child) => child.kill());
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  } catch {
    // WebView2 can hold on to its profile for a moment; it is only a temp folder.
  }
  process.exit();
}
