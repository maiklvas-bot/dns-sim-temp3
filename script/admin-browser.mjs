// Приёмка кабинета администратора в новом виде: production-сборка с боевым CSP, STORE_SCENE=on и off.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки. База временная, вне репозитория.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const SIZES = [[1920, 950], [1366, 650]];
const THEMES = ["dark", "light"];
const shots = process.env.SHOTS || "";
const password = "AdminAcceptanceAdmin!123";
const executablePath = process.env.CHROME || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;

if (!existsSync("dist/index.cjs")) throw new Error("Сначала npm run build");
if (shots) mkdirSync(shots, { recursive: true });

// Сервер пишет загрузки в uploads/ рабочей папки: после прогона убираем только свои файлы.
const uploaded = () => (existsSync("uploads") ? readdirSync("uploads") : []);
const uploadedBefore = new Set(uploaded());

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function startServer(storeScene) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dns-adm-"));
  const env = {
    ...process.env,
    SQLITE_PATH: path.join(dir, "adm.db"),
    SESSION_SECRET: "admin-acceptance-session-secret-00000000000",
    ADMIN_PASSWORD: password,
    EVALUATOR_PASSWORD: "AdminAcceptanceEvaluator!123",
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

/** Администратор: вход запросом, дальше обычные страницы. Ошибки консоли, CSP и 4xx копятся. */
async function adminPage(browser, base, [width, height], theme) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const login = await context.request.post(`${base}/api/staff/login`, { data: { role: "admin", username: "admin", password } });
  assert.ok(login.ok(), `вход администратора: ${login.status()}`);
  const { csrfToken } = await login.json();
  await context.addInitScript(([look, token]) => {
    if (!localStorage.getItem("dns-simcenter-theme")) localStorage.setItem("dns-simcenter-theme", look);
    localStorage.setItem("dns-simcenter.csrfToken", token);
    document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
  }, [theme, csrfToken]);
  const page = await context.newPage();
  const errors = [];
  const writes = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("response", (response) => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  page.on("console", (message) => { if (message.type() === "error") errors.push(`console: ${message.text()} ${message.location().url}`); });
  page.on("request", (request) => {
    if (request.method() === "GET" || !request.url().includes("/api/")) return;
    writes.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() });
  });
  await page.goto(`${base}/#/admin`);
  return { context, page, errors, writes, csrfToken, base };
}

const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

/** Новый вид не шире окна и не прокручивается вбок; таблицы прокручиваются сами. */
async function assertNoSideScroll(page, where) {
  const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll(".cab-main")]
    .filter((node) => node.scrollWidth > node.clientWidth + 1)
    .map((node) => `${node.className || node.tagName}: ${node.scrollWidth}>${node.clientWidth}`));
  assert.deepEqual(wide, [], `горизонтальная прокрутка, ${where}`);
}

/** Открыть раздел из меню; у вложенных сначала раскрывается группа. */
async function open(page, ...ids) {
  for (const id of ids) await page.getByTestId(`cab-menu-${id}`).click();
}

async function screen(admin, name, tag) {
  const { page } = admin;
  await page.getByTestId(`adm-screen-${name}`).waitFor();
  await page.waitForTimeout(400);
  await assertNoSideScroll(page, `${name} ${tag}`);
  const clipped = await page.locator(".cab-nav-items").evaluate((box) => box.scrollHeight - box.clientHeight);
  assert.ok(clipped <= 1, `меню обрезано на ${clipped}px: ${name} ${tag}`);
  await shot(page, `${name}-${tag}`);
}

async function homeUsersLog(admin, tag) {
  const { page } = admin;
  await screen(admin, "dashboard", tag);
  await page.getByTestId("adm-numbers").waitFor();
  const all = page.getByTestId("adm-profile-all");
  const rows = page.locator("[data-testid=adm-profile] .adm-comp");
  const short = await rows.count();
  await all.click();
  assert.ok((await rows.count()) > short, "профиль не раскрылся");
  await all.click();

  await open(page, "users");
  await page.locator(".adm-cab table tbody tr").first().waitFor();
  assert.ok((await page.locator(".adm-cab table tbody tr").count()) >= 2, "учётные записи не показаны");
  await screen(admin, "users", tag);

  await open(page, "log");
  await page.getByTestId("adm-log-table").waitFor();
  await screen(admin, "log", tag);
  const filtered = page.waitForRequest((r) => r.url().includes("/api/admin/audit-logs?") && r.url().includes("outcome=success"));
  await page.getByTestId("adm-log-outcome").selectOption("success");
  await filtered;
  await page.getByRole("button", { name: /Открыть подробности события/ }).first().click();
  await page.getByTestId("adm-log-details").waitFor();
  await shot(page, `log-details-${tag}`);
  await page.keyboard.press("Escape");

  await open(page, "help");
  await page.getByTestId("adm-screen-help").waitFor();
  await page.waitForTimeout(500);
  await shot(page, `help-${tag}`);
  await open(page, "feedback");
  await page.getByTestId("feedback-dialog").waitFor();
  await shot(page, `feedback-${tag}`);
  await page.keyboard.press("Escape");
  await open(page, "news");
  await page.getByText("История изменений продукта").waitFor();
  await page.keyboard.press("Escape");
  await open(page, "dashboard");
  await screen(admin, "dashboard", tag);
}

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const lastWrite = (admin, path) => admin.writes.filter((item) => item.path === path).at(-1);
async function save(admin, button, path) {
  const answer = admin.page.waitForResponse((r) => r.request().method() !== "GET" && new URL(r.url()).pathname === path);
  await button.click();
  assert.ok((await answer).ok(), `сохранение ${path}`);
  return lastWrite(admin, path).body;
}

async function settings(admin, tag) {
  const { page } = admin;
  const id = (value) => page.getByTestId(value);
  await open(page, "settings");
  await screen(admin, "settings", `rhythm-${tag}`);
  assert.equal(await page.locator(".adm-cab .cab-chip", { hasText: "сейчас не используется" }).count(), 4, "пометка у четырёх неработающих настроек");

  const reminder = id("adm-set-reminderIntervalSeconds");
  const before = await reminder.inputValue();
  await reminder.fill("7");
  // Уход с несохранённым спрашивает; «Остаться» ничего не меняет.
  await open(page, "users");
  await id("adm-unsaved").waitFor();
  await shot(page, `settings-unsaved-${tag}`);
  await id("adm-stay").click();
  assert.equal(await reminder.inputValue(), "7");
  // Загрузка файла обновляет контент: несохранённое остаётся.
  await open(page, "settings-media");
  const refetched = page.waitForResponse((r) => r.url().includes("/api/staff/content"));
  await id("adm-upload-waiting").setInputFiles({ name: `wait-${tag}.png`, mimeType: "image/png", buffer: PNG });
  await refetched;
  await page.locator(".adm-cab img.adm-preview").waitFor();
  await id("adm-play-callSoundAssetId").click();
  await page.getByText("Играет").first().waitFor();
  await screen(admin, "settings", `media-${tag}`);
  await open(page, "settings-rhythm");
  assert.equal(await reminder.inputValue(), "7", "обновление контента затёрло правку");
  await open(page, "users");
  await id("adm-leave").click();
  await screen(admin, "users", tag);
  await open(page, "settings");
  assert.equal(await reminder.inputValue(), before, "отменённая правка осталась");

  await open(page, "settings-briefing");
  await id("adm-briefing-template").click();
  const marker = "{{instructionVideoBlock}}";
  const markers = async () => (await id("adm-briefing-html").inputValue()).split(marker).length - 1;
  await id("adm-briefing-video").click();
  assert.equal(await markers(), 1, "видео-блок в шаблоне задвоился");
  await id("adm-briefing-html").fill("<p>Текст</p>");
  await id("adm-briefing-video").click();
  assert.equal(await markers(), 1, "видео-блок не вставлен");
  await screen(admin, "settings", `briefing-${tag}`);
  await open(page, "settings-mail");
  await id("adm-mail-check").click();
  await page.getByText("SMTP не сконфигурирован").waitFor();
  await screen(admin, "settings", `mail-${tag}`);
  await open(page, "settings-rhythm");
  await reminder.fill("4");
  await id("adm-set-mediumAutoCaseCount").fill("11");
  const body = await save(admin, id("adm-settings-save"), "/api/admin/settings");
  assert.equal(body.reminderIntervalSeconds, 4);
  assert.equal(body.mediumAutoCaseCount, 11);
  await id("adm-settings-discard").waitFor({ state: "detached" });
  await reminder.fill(before);
  await save(admin, id("adm-settings-save"), "/api/admin/settings");
}

/** Тело сохранения настроек в новом виде то же, что в прежнем. */
async function sameSettings(browser, base) {
  const bodies = [];
  for (const size of [[1000, 700], SIZES[1]]) {
    const admin = await adminPage(browser, base, size, "dark");
    const { page } = admin;
    if (size[0] < 1024) {
      await page.locator(".dns-admin-structure-nav").getByRole("button", { name: "Настройки" }).click();
      const field = page.locator(".dns-admin-shell").getByText("Повтор напоминания").first().locator("xpath=ancestor::div[2]").locator("input");
      await field.waitFor();
      await field.fill("5");
      bodies.push(await save(admin, page.getByRole("button", { name: "Сохранить", exact: true }), "/api/admin/settings"));
    } else {
      await open(page, "settings");
      await page.getByTestId("adm-set-reminderIntervalSeconds").fill("5");
      bodies.push(await save(admin, page.getByTestId("adm-settings-save"), "/api/admin/settings"));
    }
    assert.deepEqual(admin.errors, [], admin.errors.join("\n"));
    await admin.context.close();
  }
  assert.equal(bodies[0].reminderIntervalSeconds, 5);
  // updatedAt ставит сервер при каждом сохранении.
  const strip = ({ updatedAt, ...body }) => body;
  assert.deepEqual(strip(bodies[1]), strip(bodies[0]), "тела сохранения настроек расходятся");
}

async function newView(browser, base) {
  for (const size of SIZES) {
    for (const theme of THEMES) {
      const tag = `${size[0]}-${theme}`;
      const admin = await adminPage(browser, base, size, theme);
      await homeUsersLog(admin, tag);
      await settings(admin, tag);
      assert.deepEqual(admin.errors, [], `${tag}\n${admin.errors.join("\n")}`);
      await admin.context.close();
      console.log(`  ${tag}`);
    }
  }
}

/** off или окно уже 1024 px: прежний кабинет. */
async function oldView(browser, base, size, label) {
  const admin = await adminPage(browser, base, size, "dark");
  await admin.page.locator(".dns-admin-shell").first().waitFor({ timeout: 30_000 });
  await admin.page.waitForTimeout(1500);
  assert.equal(await admin.page.getByTestId("cab2").count(), 0, `${label}: открылся новый вид`);
  await shot(admin.page, label);
  assert.deepEqual(admin.errors, [], `${label}\n${admin.errors.join("\n")}`);
  await admin.context.close();
}

const browser = await chromium.launch({ executablePath, args: ["--no-proxy-server"] });
try {
  for (const storeScene of (process.env.ONLY ? [process.env.ONLY] : ["on", "off"])) {
    const server = await startServer(storeScene);
    try {
      if (storeScene === "on") {
        await oldView(browser, server.base, [1000, 700], "narrow");
        await sameSettings(browser, server.base);
        await newView(browser, server.base);
      } else {
        await oldView(browser, server.base, SIZES[1], "off");
      }
      console.log(`STORE_SCENE=${storeScene}: прошло`);
    } finally {
      server.stop();
    }
  }
} finally {
  await browser.close();
  for (const name of uploaded()) if (!uploadedBefore.has(name)) rmSync(path.join("uploads", name), { force: true });
}
