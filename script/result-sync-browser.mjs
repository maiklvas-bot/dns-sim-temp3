// Итог смены по правилу оценки 2 в браузере: повторное чтение без записи, обрыв связи, потеря доступа.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки экрана ожидания. База временная, вне репозитория.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import Database from "better-sqlite3";

const SIZES = [[1366, 650], [1920, 950]];
const THEMES = ["dark", "light"];
const shots = process.env.SHOTS || "";
const password = "ResultSyncPassword!12345";
const executablePath = process.env.CHROME || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

if (!existsSync("dist/index.cjs")) throw new Error("Сначала npm run build");
if (shots) mkdirSync(shots, { recursive: true });

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

async function startServer(storeScene) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dns-result-"));
  const env = { ...process.env, SQLITE_PATH: path.join(dir, "r.db"), SESSION_SECRET: "result-sync-session-secret-000000000000",
    ADMIN_PASSWORD: password, EVALUATOR_PASSWORD: password, HOST: "127.0.0.1", PORT: String(await freePort()), STORE_SCENE: storeScene };
  const base = `http://127.0.0.1:${env.PORT}`;
  const boot = async () => {
    const logs = [];
    const child = spawn(process.execPath, [path.resolve("dist/index.cjs")], { env: { ...env, NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => logs.push(String(chunk)));
    child.stderr.on("data", (chunk) => logs.push(String(chunk)));
    for (let attempt = 0; ; attempt += 1) {
      if (child.exitCode != null || attempt > 120) throw new Error(`Сервер не поднялся.\n${logs.join("")}`);
      if (await fetch(`${base}/api/health`).then((r) => r.ok, () => false)) return child;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  // Таблицы создаёт сам сервер: поднять, остановить, наполнить и поднять снова.
  const first = await boot();
  await new Promise((resolve) => { first.once("exit", resolve); first.kill("SIGTERM"); });
  const seeded = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "script/seed-simulation-content.ts", "script/bootstrap-content.json"], { env, encoding: "utf8" });
  assert.equal(seeded.status, 0, seeded.stderr);
  const child = await boot();
  return { base, db: env.SQLITE_PATH, stop: () => { child.kill("SIGTERM"); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}

const problems = [];

async function context(browser, base, theme, size = SIZES[0], role) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  let csrf = "";
  if (role) {
    const login = await ctx.request.post(`${base}/api/staff/login`, { data: { role, username: role, password } });
    assert.ok(login.ok(), `login ${role} ${login.status()}`);
    csrf = (await login.json()).csrfToken;
  }
  await ctx.addInitScript(([look, token]) => {
    if (!localStorage.getItem("dns-simcenter-theme")) localStorage.setItem("dns-simcenter-theme", look);
    if (token) localStorage.setItem("dns-simcenter.csrfToken", token);
  }, [theme, csrf]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
  return { ctx, page, csrf };
}

const results = [];
async function snapAwaiting(page, name) {
  assert.equal(await page.locator("[data-testid=awaiting-result] [role=alert]").count(), 1, `${name}: сообщение должно быть одно`);
  if (!shots) return;
  for (const theme of THEMES) for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate((t) => localStorage.setItem("dns-simcenter-theme", t), theme);
    await page.reload();
    await page.getByTestId("awaiting-result").waitFor({ timeout: 40_000 });
    await page.locator("[data-testid=awaiting-result] [role=alert]").first().waitFor({ timeout: 40_000 });
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shots, `${name}-${w}-${theme}.png`) });
  }
  await page.setViewportSize({ width: 1366, height: 650 });
}

async function play(browser, server, evaluator, name, desk, beforeEnd, setup) {
  const created = await evaluator.ctx.request.post(`${server.base}/api/live-sessions`, {
    headers: { Origin: server.base, "X-CSRF-Token": evaluator.csrf },
    data: { assessorName: "Оценщик", participantName: name, manualSelection: true, timeLimit: 30, speedMultiplier: 10,
      selectedCaseIds: ["CASE-03", "CASE-07"], enabledChannels: { audio: false, email: true, messenger: true, video: true } },
  });
  assert.ok(created.ok(), await created.text());
  const { accessCode } = await created.json();
  const p = await context(browser, server.base, "dark");
  const { page } = p;
  await setup?.(page);
  await page.goto(`${server.base}/#/student`);
  await page.getByTestId("student-live-access-code").fill(accessCode);
  await page.getByTestId("student-join-live-session").click();
  if (desk) {
    await page.waitForFunction(() => document.querySelector("[data-testid=desk-start]")?.disabled === false, null, { timeout: 90_000 });
    await page.getByTestId("desk-start").click();
  } else {
    await page.getByTestId("button-end").waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(12_000);
  await beforeEnd?.(page);
  if (desk) {
    if (await page.getByTestId("desk-front-2").getAttribute("aria-pressed") !== "true") await page.getByTestId("desk-front-2").click();
    await page.waitForTimeout(1000);
    await page.getByTestId("button-end").click();
    await page.getByTestId("desk-finish-confirm").click();
    await page.waitForFunction(() => { const b = document.querySelector("[data-testid=desk-results]"); return b && !b.disabled; }, null, { timeout: 60_000 });
    await page.getByTestId("desk-results").click();
  } else {
    await page.getByTestId("button-end").dispatchEvent("click");
  }
  await page.waitForURL(/#\/results/, { timeout: 90_000 });
  return p;
}

const lastSession = (server, sql) => {
  const db = new Database(server.db);
  try { return db.prepare(sql).run(); } finally { db.close(); }
};

/** Перезагрузка завершённой смены: ключ отправки есть, итога в приложении нет. */
async function reread(browser, server, evaluator, rule, mode) {
  const label = `правило ${rule}, ${mode}`;
  const p = await play(browser, server, evaluator, `Чтение ${rule} ${mode}`, false, async () => {
    if (rule === 1) lastSession(server, "UPDATE simulation_sessions SET scoring_snapshot_json = json_remove(scoring_snapshot_json, '$.scoringRule') WHERE id = (SELECT max(id) FROM simulation_sessions)");
  });
  const { page } = p;
  const ready = async () => {
    await page.getByTestId("button-export-pdf").first().waitFor({ timeout: 40_000 });
    await page.waitForTimeout(2500);
    return (await page.locator("body").innerText()).replace(/\s+/g, " ");
  };
  const before = await ready();
  const strip = (value) => { if (value && typeof value === "object") { delete value.serverResult; Object.values(value).forEach(strip); } return value; };
  if (mode === "live-восстановление") {
    await page.route("**/api/live-sessions/**", async (route) => {
      const response = await route.fetch();
      const body = await response.json().catch(() => null);
      await route.fulfill(body ? { response, json: strip(body) } : { response });
    });
    await page.routeWebSocket(/liveSessionId=/, (ws) => {
      const real = ws.connectToServer();
      real.onMessage((message) => ws.send(JSON.stringify(strip(JSON.parse(String(message))))));
    });
  }
  await page.evaluate((normal) => {
    const key = "rrs.runtime-draft";
    const draft = JSON.parse(sessionStorage.getItem(key));
    if (!draft.completedSessionKey) throw new Error("в черновике нет ключа отправки");
    delete draft.state.serverResult;
    if (normal) {
      draft.liveRole = "standalone";
      draft.liveSessionId = null;
      for (const item of ["rrs.live.role", "rrs.live.config", "rrs.live.join-state"]) { sessionStorage.removeItem(item); localStorage.removeItem(item); }
    }
    sessionStorage.setItem(key, JSON.stringify(draft));
  }, mode === "обычный черновик");
  const seen = [];
  page.on("request", (r) => { if (r.url().includes("/api/sessions/")) seen.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  await page.reload();
  const after = await ready();
  const writes = seen.filter((line) => /^(PUT|PATCH) |\/tasks$/.test(line));
  assert.ok(seen.some((line) => /^GET .*\/result$/.test(line)), `${label}: нет чтения итога: ${seen.join("; ")}`);
  assert.deepEqual(writes, [], `${label}: запись после перезагрузки`);
  assert.equal(after, before, `${label}: числа изменились`);
  assert.equal(await page.getByTestId("skipped-notice").count() > 0, rule === 2, `${label}: пропуски`);
  results.push(`ok ${label}: ${seen.join("; ")}`);
  await p.ctx.close();
}

async function noLink(browser, server, evaluator, desk, tag) {
  const outage = (route) => route.fulfill({ status: 503, json: { message: "нет связи" } });
  const p = await play(browser, server, evaluator, `Связь ${tag}`, desk, null, (page) => page.route("**/api/sessions/*/tasks", outage));
  const { page } = p;
  await page.getByTestId("awaiting-result").getByRole("alert").filter({ hasText: "Нет связи" }).waitFor({ timeout: 40_000 });
  await snapAwaiting(page, `${tag}-awaiting-offline`);
  await page.unroute("**/api/sessions/*/tasks", outage);
  await page.getByTestId("skipped-notice").first().waitFor({ timeout: 90_000 });
  results.push(`ok ${tag}: /tasks 503 → сообщение о связи, после восстановления итог сам`);
  await p.ctx.close();
}

async function accessLost(browser, server, evaluator, desk, tag) {
  const denied = (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 401, json: { message: "нет доступа" } }) : route.continue());
  const p = await play(browser, server, evaluator, `Доступ ${tag}`, desk, (page) => page.route("**/api/sessions/*/result", denied));
  const { page } = p;
  const banner = page.getByTestId("awaiting-result").getByTestId("link-problem");
  await banner.waitFor({ timeout: 40_000 });
  await snapAwaiting(page, `${tag}-awaiting-access`);
  await page.unroute("**/api/sessions/*/result", denied);
  await page.getByTestId("link-problem-action").filter({ hasText: "Продолжить здесь" }).click();
  await page.getByTestId("skipped-notice").first().waitFor({ timeout: 40_000 });
  assert.equal(await page.getByTestId("link-problem").count(), 0, "полоса доступа осталась");
  results.push(`ok ${tag}: 401 → «Продолжить здесь» → итог`);
  await p.ctx.close();
}

/** Без live-сессии (проверка смены сотрудником): тот же черновик, но без ключей участника. */
const toStandalone = (page) => page.evaluate(() => {
  const key = "rrs.runtime-draft";
  const draft = JSON.parse(sessionStorage.getItem(key));
  draft.liveRole = "standalone";
  draft.liveSessionId = null;
  for (const item of ["rrs.live.role", "rrs.live.config", "rrs.live.join-state"]) { sessionStorage.removeItem(item); localStorage.removeItem(item); }
  sessionStorage.setItem(key, JSON.stringify(draft));
});

/** Без смены токена «Продолжить здесь» должна повторить отправку итога. */
async function accessStandalone(browser, server, evaluator, desk, tag) {
  const denied = (route) => (route.request().method() === "PUT" ? route.fulfill({ status: 401, json: { message: "нет доступа" } }) : route.continue());
  const p = await play(browser, server, evaluator, `Без кода ${tag}`, desk, null, (page) => page.route("**/api/sessions/*/result", denied));
  const { page } = p;
  const banner = page.getByTestId("awaiting-result").getByTestId("link-problem");
  await banner.waitFor({ timeout: 40_000 });
  await toStandalone(page);
  await page.reload();
  await banner.waitFor({ timeout: 40_000 });
  await page.unroute("**/api/sessions/*/result", denied);
  await page.getByTestId("link-problem-action").click();
  await page.getByTestId("skipped-notice").first().waitFor({ timeout: 20_000 });
  results.push(`ok ${tag}: 401 без live-сессии → «Продолжить здесь» → итог`);
  await p.ctx.close();
}

const browser = await chromium.launch({ executablePath });
try {
  for (const scene of (process.env.SCENES || "on,off").split(",")) {
    const server = await startServer(scene);
    try {
      const evaluator = await context(browser, server.base, "dark", SIZES[0], "evaluator");
      const desk = scene === "on";
      const tag = desk ? "new" : "old";
      const only = (process.env.ONLY || "read,link,access,standalone").split(",");
      if (!desk && only.includes("read")) for (const rule of [1, 2]) for (const mode of ["обычный черновик", "live-восстановление"]) await reread(browser, server, evaluator, rule, mode);
      if (only.includes("link")) await noLink(browser, server, evaluator, desk, tag);
      if (only.includes("access")) await accessLost(browser, server, evaluator, desk, tag);
      if (only.includes("standalone")) await accessStandalone(browser, server, evaluator, desk, tag);
      await evaluator.ctx.close();
    } finally {
      server.stop();
    }
  }
} finally {
  await browser.close();
  console.log(results.join("\n"));
}
assert.deepEqual([...new Set(problems)], [], "ошибки на странице");
