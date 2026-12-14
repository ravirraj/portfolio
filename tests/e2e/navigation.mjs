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
  const port = Number(process.env.E2E_PORT ?? 3209);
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

    // 1. Desktop: open every homepage project, check scrollY=0, Back to portfolio, and scroll restoration
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
    });
    const page = await ctx.newPage();
    await page.goto(baseUrl, { waitUntil: "networkidle" });

    const homeProjectHrefs = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll('#projects a[href^="/projects/"]'),
      ).map((a) => a.getAttribute("href")),
    );
    assert(
      homeProjectHrefs.length >= 4,
      `Expected >=4 homepage project links, got ${homeProjectHrefs.length}`,
    );

    for (const href of homeProjectHrefs) {
      const card = page.locator(`#projects a[href="${href}"]`).first();
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(100);
      const beforeScrollY = await page.evaluate(() =>
        Math.round(window.scrollY),
      );

      await card.click();
      await page.waitForURL(`**${href}`);
      await page.waitForTimeout(200);

      const detail = await page.evaluate(() => ({
        scrollY: Math.round(window.scrollY),
        backText: document.querySelector("article a")?.textContent?.trim(),
        backHref: document.querySelector("article a")?.getAttribute("href"),
      }));
      assert(
        detail.scrollY === 0,
        `${href} opened at scrollY=${detail.scrollY}, expected 0`,
      );
      assert(
        detail.backText === "Back to portfolio",
        `${href} backText="${detail.backText}"`,
      );
      assert(detail.backHref === "/", `${href} backHref="${detail.backHref}"`);

      await page.locator("article a").first().click();
      await page.waitForURL(`${baseUrl}/`);
      await page.waitForTimeout(200);
      const restoredScrollY = await page.evaluate(() =>
        Math.round(window.scrollY),
      );
      assert(
        Math.abs(restoredScrollY - beforeScrollY) <= 40,
        `Homepage scroll not restored after ${href}: got ${restoredScrollY}, expected ~${beforeScrollY}`,
      );
    }

    // 2. Rapid mid-Lenis animation click while scrolling
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(100);
    await page.mouse.wheel(0, 1400);
    await page.waitForTimeout(25);
    const scrollAtRapidClick = await page.evaluate(() => {
      const y = Math.round(window.scrollY);
      document.querySelector('#projects a[href="/projects/echoid"]').click();
      return y;
    });
    await page.waitForURL("**/projects/echoid");
    await page.waitForTimeout(350);
    const rapidScrollY = await page.evaluate(() => Math.round(window.scrollY));
    assert(
      rapidScrollY === 0,
      `Mid-Lenis rapid click jumped to scrollY=${rapidScrollY}`,
    );

    // 3. Browser back & forward navigation
    await page.goBack();
    await page.waitForURL(`${baseUrl}/`);
    await page.waitForTimeout(250);
    const backScrollY = await page.evaluate(() => Math.round(window.scrollY));
    assert(
      backScrollY > 150 && Math.abs(backScrollY - scrollAtRapidClick) <= 100,
      `Browser back did not preserve scrollY (${backScrollY} vs ${scrollAtRapidClick})`,
    );
    await page.goForward();
    await page.waitForURL("**/projects/echoid");

    // 4. All Projects (/projects): Systems filter + scroll restoration
    await page.goto(`${baseUrl}/projects`, { waitUntil: "networkidle" });
    await page.click('button:has-text("Systems")');
    await page.waitForTimeout(100);
    await page.evaluate(() => window.scrollTo(0, 220));
    await page.waitForTimeout(100);
    const projectsScrollBefore = await page.evaluate(() =>
      Math.round(window.scrollY),
    );
    await page.locator('a[href^="/projects/"]').first().click();
    await page.waitForURL("**/projects/*");
    await page.waitForTimeout(200);

    const fromProjects = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      backText: document.querySelector("article a")?.textContent?.trim(),
      backHref: document.querySelector("article a")?.getAttribute("href"),
    }));
    assert(
      fromProjects.scrollY === 0,
      `From /projects opened at scrollY=${fromProjects.scrollY}`,
    );
    assert(
      fromProjects.backText === "Back to projects",
      `Got "${fromProjects.backText}"`,
    );
    assert(
      fromProjects.backHref === "/projects",
      `Got "${fromProjects.backHref}"`,
    );

    await page.locator("article a").first().click();
    await page.waitForURL(`${baseUrl}/projects`);
    await page.waitForTimeout(250);
    const restoredProjects = await page.evaluate(() => ({
      scrollY: Math.round(window.scrollY),
      systemsPressed: document
        .querySelector('button[aria-pressed="true"]')
        ?.textContent?.trim(),
    }));
    assert(
      restoredProjects.systemsPressed === "Systems",
      `Filter not restored: ${restoredProjects.systemsPressed}`,
    );
    assert(
      Math.abs(restoredProjects.scrollY - projectsScrollBefore) <= 40,
      `Projects scroll not restored: ${restoredProjects.scrollY} vs ${projectsScrollBefore}`,
    );

    // 5. Refresh on project detail falls back to /projects
    await page.goto(`${baseUrl}/`, { waitUntil: "networkidle" });
    await page.locator('#projects a[href="/projects/echoid"]').first().click();
    await page.waitForURL("**/projects/echoid");
    await page.reload({ waitUntil: "networkidle" });
    const afterRefresh = await page.evaluate(() => ({
      backText: document.querySelector("article a")?.textContent?.trim(),
      backHref: document.querySelector("article a")?.getAttribute("href"),
    }));
    assert(
      afterRefresh.backText === "Back to projects" &&
        afterRefresh.backHref === "/projects",
      "After refresh fallback failed",
    );

    // 6. Direct URL in fresh tab falls back to /projects
    const directCtx = await browser.newContext();
    const directPage = await directCtx.newPage();
    await directPage.goto(`${baseUrl}/projects/inkrush`, {
      waitUntil: "networkidle",
    });
    const directBack = await directPage.evaluate(() => ({
      backText: document.querySelector("article a")?.textContent?.trim(),
      backHref: document.querySelector("article a")?.getAttribute("href"),
    }));
    assert(
      directBack.backText === "Back to projects" &&
        directBack.backHref === "/projects",
      "Direct URL fallback failed",
    );
    await directCtx.close();

    // 7. Hash anchor + homepage refresh + filter restoration + modified click + stale storage
    await page.goto(`${baseUrl}/#projects`, { waitUntil: "networkidle" });
    await page.waitForTimeout(200);
    const anchorScrollY = await page.evaluate(() => Math.round(window.scrollY));
    assert(
      anchorScrollY > 400,
      `Hash anchor /#projects did not stay scrolled (${anchorScrollY})`,
    );

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.reload({ waitUntil: "networkidle" });
    await page.locator('#projects button:has-text("Full-Stack")').click();
    await page.waitForTimeout(100);
    const fsCard = page.locator('#projects a[href^="/projects/"]').first();
    await fsCard.scrollIntoViewIfNeeded();
    const homeFilterBeforeY = await page.evaluate(() =>
      Math.round(window.scrollY),
    );
    await fsCard.click();
    await page.waitForURL("**/projects/*");
    await page.locator("article a").first().click();
    await page.waitForURL(`${baseUrl}/`);
    await page.waitForTimeout(200);
    const homeFilterRestored = await page.evaluate(() => ({
      pressed: document
        .querySelector('#projects button[aria-pressed="true"]')
        ?.textContent?.trim(),
      scrollY: Math.round(window.scrollY),
      pendingLeft: sessionStorage.getItem("portfolio:project-nav"),
    }));
    assert(
      homeFilterRestored.pressed === "Full-Stack",
      `Homepage filter not restored: ${homeFilterRestored.pressed}`,
    );
    assert(
      Math.abs(homeFilterRestored.scrollY - homeFilterBeforeY) <= 40,
      "Homepage scroll after refresh not restored",
    );
    assert(
      homeFilterRestored.pendingLeft === null,
      "Pending scroll restore was not consumed once",
    );

    await page.evaluate(() => sessionStorage.clear());
    await page
      .locator('#projects a[href^="/projects/"]')
      .first()
      .click({ modifiers: ["Control"] });
    const originAfterCtrlClick = await page.evaluate(() =>
      sessionStorage.getItem("portfolio:project-nav"),
    );
    assert(
      originAfterCtrlClick === null,
      `Ctrl+click should not save origin, got ${originAfterCtrlClick}`,
    );

    await page.evaluate(() => {
      sessionStorage.setItem(
        "portfolio:project-nav",
        JSON.stringify({
          stage: "origin",
          path: "/",
          scrollY: 999,
          slug: "other-slug",
        }),
      );
    });
    await page.goto(`${baseUrl}/projects/echoid`, { waitUntil: "networkidle" });
    const staleOriginCheck = await page.evaluate(() => ({
      backText: document.querySelector("article a")?.textContent?.trim(),
      backHref: document.querySelector("article a")?.getAttribute("href"),
      cleared: sessionStorage.getItem("portfolio:project-nav"),
    }));
    assert(
      staleOriginCheck.backText === "Back to projects" &&
        staleOriginCheck.backHref === "/projects",
      "Stale origin not ignored",
    );
    assert(staleOriginCheck.cleared === null, "Stale origin not cleared");
    await ctx.close();

    // 8. Reduced-motion mode
    const rmCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: "reduce",
    });
    const rmPage = await rmCtx.newPage();
    await rmPage.goto(baseUrl, { waitUntil: "networkidle" });
    const rmCard = rmPage
      .locator('#projects a[href="/projects/echoid"]')
      .first();
    await rmCard.scrollIntoViewIfNeeded();
    const rmBefore = await rmPage.evaluate(() => Math.round(window.scrollY));
    await rmCard.click();
    await rmPage.waitForURL("**/projects/echoid");
    await rmPage.waitForTimeout(150);
    assert(
      (await rmPage.evaluate(() => Math.round(window.scrollY))) === 0,
      "Reduced motion forward scroll != 0",
    );
    await rmPage.locator("article a").first().click();
    await rmPage.waitForURL(`${baseUrl}/`);
    await rmPage.waitForTimeout(150);
    const rmRestored = await rmPage.evaluate(() => Math.round(window.scrollY));
    assert(
      Math.abs(rmRestored - rmBefore) <= 40,
      `Reduced motion restore failed: ${rmRestored} vs ${rmBefore}`,
    );
    await rmCtx.close();

    // 9. Mobile + Chatbot independent scrolling & scroll lock
    const mobCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const mobPage = await mobCtx.newPage();
    await mobPage.goto(baseUrl, { waitUntil: "networkidle" });
    await mobPage
      .locator('#projects a[href="/projects/echoid"]')
      .first()
      .scrollIntoViewIfNeeded();
    await mobPage
      .locator('#projects a[href="/projects/echoid"]')
      .first()
      .click();
    await mobPage.waitForURL("**/projects/echoid");
    await mobPage.waitForTimeout(150);
    assert(
      (await mobPage.evaluate(() => Math.round(window.scrollY))) === 0,
      "Mobile forward scroll != 0",
    );
    await mobPage.locator("article a").first().click();
    await mobPage.waitForURL(`${baseUrl}/`);
    await mobPage.waitForTimeout(150);

    await mobPage.click('button[aria-label="Ask about my work"]');
    await mobPage
      .locator('button:has-text("What have you built?")')
      .waitFor({ state: "visible" });
    const mobChatState = await mobPage.evaluate(() => ({
      bodyOverflow: document.body.style.overflow,
      overscroll: getComputedStyle(
        document.querySelector('[role="dialog"] .overflow-y-auto'),
      ).overscrollBehaviorY,
    }));
    assert(
      mobChatState.bodyOverflow === "hidden",
      `Mobile chatbot body lock failed: ${mobChatState.bodyOverflow}`,
    );
    assert(
      mobChatState.overscroll === "contain",
      `Chatbot overscroll failed: ${mobChatState.overscroll}`,
    );
    await mobCtx.close();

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
