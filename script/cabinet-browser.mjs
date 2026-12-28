// Приёмка нового вида кабинетов (вход и итоги): production-сборка с боевым CSP, STORE_SCENE=on и off.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки. База временная, вне репозитория.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const SIZES = [[1920, 950], [1366, 650]];
const THEMES = ["dark", "light"];
const shots = process.env.SHOTS || "";
const password = "CabinetAcceptanceEvaluator!123";
const executablePath = process.env.CHROME || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

if (!existsSync("dist/index.cjs")) throw new Error("Сначала npm run build");
if (shots) mkdirSync(shots, { recursive: true });

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function startServer(storeScene) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dns-cab-"));
  const env = {
    ...process.env,
    SQLITE_PATH: path.join(dir, "cab.db"),
    SESSION_SECRET: "cabinet-acceptance-session-secret-000000000",
    ADMIN_PASSWORD: "CabinetAcceptanceAdmin!123",
    EVALUATOR_PASSWORD: password,
    HOST: "127.0.0.1",
    PORT: String(await freePort()),
    STORE_SCENE: storeScene,
  };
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
  return { base, stop: () => { child.kill("SIGTERM"); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } };
}

/** Страница копит ошибки консоли и нарушения CSP; ожидаемые отказы сервера перечисляет сценарий. */
async function openPage(browser, { width, height }, theme, storage) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, ...(storage ? { storageState: storage } : {}) });
  await context.addInitScript((value) => {
    if (!localStorage.getItem("dns-simcenter-theme")) localStorage.setItem("dns-simcenter-theme", value);
    document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
  }, theme);
  const page = await context.newPage();
  const errors = [];
  const expected = [];
  const allowed = (url, status) => expected.some(([part, code]) => url.includes(part) && code === status);
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("response", (response) => { if (response.status() >= 400 && !allowed(response.url(), response.status())) errors.push(`${response.status()} ${response.url()}`); });
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (expected.some(([part]) => message.location().url.includes(part))) return;
    // Отказ по неверному коду приложение само пишет в консоль.
    if (expected.length && message.text().startsWith("Failed to join live session")) return;
    errors.push(`console: ${message.text()} ${message.location().url}`);
  });
  return { context, page, errors, expected };
}

async function assertNoSideScroll(page, where) {
  const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".cab-main, .cab-join-body")]
    .filter((node) => node.scrollWidth > node.clientWidth + 1)
    .map((node) => `${node.className || node.tagName}: ${node.scrollWidth}>${node.clientWidth}`));
  assert.deepEqual(wide, [], `горизонтальная прокрутка, ${where}`);
}

const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

async function joinScreens(browser, base, scene) {
  for (const size of scene === "on" ? SIZES : [SIZES[0]]) {
    for (const theme of scene === "on" ? THEMES : ["dark"]) {
      const [width, height] = size;
      const tag = `${scene}-${width}-${theme}`;
      const { context, page, errors, expected } = await openPage(browser, { width, height }, theme);
      await page.goto(`${base}/#/`);
      await page.getByTestId("role-participant").waitFor();
      assert.equal(await page.getByTestId("cab2").count(), scene === "on" ? 1 : 0, `вид главной при STORE_SCENE=${scene}`);
      await assertNoSideScroll(page, `главная ${tag}`);
      await shot(page, `home-${tag}`);
      if (scene === "off") await page.getByTestId("role-participant").click();
      expected.push(["/api/zrd/match/join", 404], ["/api/live-sessions/join", 404]);
      await page.getByTestId("student-live-access-code").fill("zzzzzz");
      await page.getByTestId("student-join-live-session").click();
      await page.getByText("Код не найден").waitFor();
      await shot(page, `joinerr-${tag}`);
      if (scene === "on") {
        await page.getByRole("button", { name: "Инструкция" }).click();
        await page.getByRole("dialog").waitFor();
        await shot(page, `briefing-${tag}`);
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "detached" });
      }

      await page.goto(`${base}/#/staff-login`);
      await page.getByTestId("staff-login-submit").click();
      await page.getByText("Введите логин и пароль").waitFor();
      expected.push(["/api/staff/login", 401]);
      await page.getByTestId("staff-login-username").fill("evaluator");
      await page.getByTestId("staff-login-password").fill("wrong-password");
      await page.getByTestId("staff-login-submit").click();
      await page.getByRole("alert").waitFor();
      await assertNoSideScroll(page, `служебный вход ${tag}`);
      await shot(page, `login-${tag}`);
      await page.getByTestId("staff-login-password").fill(password);
      await page.getByTestId("staff-login-submit").click();
      await page.waitForURL(/#\/evaluator/);
      assert.deepEqual(errors, [], `вход ${tag}`);
      await context.close();
    }
  }
}

const browser = await chromium.launch({ executablePath, headless: true });
try {
  for (const scene of ["on", "off"]) {
    const server = await startServer(scene);
    try {
      await joinScreens(browser, server.base, scene);
      console.log(`Вход при STORE_SCENE=${scene}: проверен.`);
    } finally {
      server.stop();
    }
  }
} finally {
  await browser.close();
}
