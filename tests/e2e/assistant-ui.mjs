import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

function loadPlaywright() {
  const pwPath = process.env.PLAYWRIGHT_MODULE_PATH;
  const req = createRequire(
    pwPath ? path.resolve(pwPath) : path.join(process.cwd(), "package.json"),
  );
  return req("playwright-core");
}

function resolveChromePath() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return undefined;
  const msPw = path.join(localAppData, "ms-playwright");
  if (!fs.existsSync(msPw)) return undefined;
  const chromiumDir = fs
    .readdirSync(msPw)
    .filter((d) => d.startsWith("chromium-"))
    .sort()
    .pop();
  if (!chromiumDir) return undefined;
  const candidate = path.join(msPw, chromiumDir, "chrome-win64", "chrome.exe");
  return fs.existsSync(candidate) ? candidate : undefined;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server at ${url} did not start within ${timeoutMs}ms`);
}

async function main() {
  const { chromium } = loadPlaywright();
  const port = Number(process.env.E2E_PORT ?? 3210);
  const baseUrl = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;
  const server = process.env.E2E_BASE_URL
    ? null
    : spawn("pnpm", ["exec", "next", "start", "-p", String(port)], {
        cwd: process.cwd(),
        shell: true,
        stdio: "ignore",
      });

  try {
    await waitForServer(baseUrl);
    const browser = await chromium.launch({
      executablePath: resolveChromePath(),
    });

    const chunksDir = path.join(process.cwd(), ".next", "static", "chunks");
    const assistantChunkFile = fs
      .readdirSync(chunksDir)
      .find(
        (f) =>
          f.endsWith(".js") &&
          fs
            .readFileSync(path.join(chunksDir, f), "utf8")
            .includes("What have you built?") &&
          fs
            .readFileSync(path.join(chunksDir, f), "utf8")
            .includes("Expand assistant"),
      );
    assert(Boolean(assistantChunkFile), "AssistantPanel chunk not found");

    // 1. Instant shell -> loaded panel -> expand/collapse -> Escape focus -> scope redirect -> theme
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await ctx.newPage();
    let releaseDelay;
    const delayed = new Promise((r) => {
      releaseDelay = r;
    });
    await page.route(`**/${assistantChunkFile}`, async (route) => {
      await delayed;
      await route.continue();
    });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page
      .locator('button[aria-label="Ask about my work"]')
      .waitFor({ state: "visible" });
    await page.click('button[aria-label="Ask about my work"]');
    await page
      .locator("text=Preparing assistant interface…")
      .waitFor({ state: "visible" });
    releaseDelay();
    await page
      .locator('button:has-text("What have you built?")')
      .waitFor({ state: "visible" });

    await page.click('button[aria-label="Expand assistant"]');
    await page.waitForTimeout(250);
    const expandedWidth = await page
      .locator('[role="dialog"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width));
    await page.click('button[aria-label="Collapse assistant"]');
    await page.waitForTimeout(250);
    const collapsedWidth = await page
      .locator('[role="dialog"]')
      .evaluate((el) => Math.round(el.getBoundingClientRect().width));
    assert(expandedWidth === 720 && collapsedWidth === 480, "Expand/collapse mismatch");

    await page.keyboard.press("Escape");
    const focusedAria = await page.evaluate(() =>
      document.activeElement?.getAttribute("aria-label"),
    );
    assert(focusedAria === "Ask about my work", "Escape did not restore focus");

    await page.click('button[aria-label="Ask about my work"]');
    await page.fill(
      'textarea[aria-label="Ask anything about my work"]',
      "Write a Python function to reverse a string",
    );
    await page.click('button[aria-label="Send message"]');
    await page
      .locator("text=Raviraj's projects, technical decisions")
      .waitFor({ state: "visible" });
    await ctx.close();

    // 2. Module load failure & recovery
    const errCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const errPage = await errCtx.newPage();
    let shouldFail = true;
    await errPage.route(`**/${assistantChunkFile}`, async (route) => {
      if (shouldFail) {
        await route.abort();
      } else {
        await route.continue();
      }
    });
    await errPage.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await errPage
      .locator('button[aria-label="Ask about my work"]')
      .waitFor({ state: "visible" });
    await errPage.click('button[aria-label="Ask about my work"]');
    await errPage
      .locator("text=Unable to load the assistant interface")
      .waitFor({ state: "visible" });
    shouldFail = false;
    await errPage.click('button:has-text("Retry")');
    await errPage
      .locator('button:has-text("What have you built?")')
      .waitFor({ state: "visible" });
    await errCtx.close();

    await browser.close();
    console.log(JSON.stringify({ allAssertionsPassed: true }));
  } finally {
    if (server) {
      if (process.platform === "win32") {
        spawn("taskkill", ["/pid", String(server.pid), "/f", "/t"], {
          stdio: "ignore",
        });
      } else {
        server.kill();
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
