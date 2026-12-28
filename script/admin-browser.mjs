// Приёмка кабинета администратора в новом виде: production-сборка с боевым CSP, STORE_SCENE=on и off.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки. База временная, вне репозитория.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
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
  const results = spawnSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "script/admin-seed-results.ts"], { env, encoding: "utf8" });
  assert.equal(results.status, 0, results.stderr);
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
  await assertStickyHeader(page, `${name} ${tag}`);
}

/** Прокрутка до конца не уводит шапку экрана с её кнопками. */
async function assertStickyHeader(page, where) {
  const header = page.locator(".cab-main.adm-cab > .cab-hd");
  if (!(await header.count())) return;
  const scrolled = await page.locator(".cab-main.adm-cab").evaluate((node) => { node.scrollTop = node.scrollHeight; return node.scrollTop; });
  const box = await header.first().boundingBox();
  assert.ok(box && box.y >= -1 && box.y <= 40, `шапка ушла (${where}): y=${box?.y}, прокрутка ${scrolled}`);
  await page.locator(".cab-main.adm-cab").evaluate((node) => { node.scrollTop = 0; });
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
      if (process.env.STEP === "cases") {
        await cases(admin, tag);
        await admin.context.close();
        return;
      }
      await homeUsersLog(admin, tag);
      await settings(admin, tag);
      await results(admin, tag);
      await schedule(admin, tag);
      await channels(admin, tag);
      await cases(admin, tag);
      if (tag === `${SIZES.at(-1)[0]}-${THEMES.at(-1)}`) await removeResult(admin);
      assert.deepEqual(admin.errors, [], `${tag}\n${admin.errors.join("\n")}`);
      await admin.context.close();
      console.log(`  ${tag}`);
    }
  }
}

async function results(admin, tag) {
  const { page } = admin;
  const id = (value) => page.getByTestId(value);
  const rows = page.locator("[data-testid=adm-results] tbody tr");
  await open(page, "results");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 7);
  assert.equal(await rows.filter({ hasText: "Пробный Ульян" }).locator("input[type=checkbox]").isDisabled(), true, "незавершённое попало в сравнение");
  await id("adm-results-status").selectOption("in_progress");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-results] tbody tr").length === 1);
  await id("adm-results-status").selectOption("");
  await id("adm-results-name").fill("Карина");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-results] tbody tr").length === 1);
  await id("adm-results-name").fill("");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-results] tbody tr").length === 7);
  await screen(admin, "results", tag);

  // Выгрузки ограничены сервером (10 за 15 минут), поэтому только в тёмной теме.
  const download = tag.endsWith("dark");
  if (download) {
    const excel = page.waitForEvent("download");
    await id("adm-results-excel").click();
    assert.match((await excel).suggestedFilename(), /\.xlsx$/);
  }
  await rows.filter({ hasText: "Пробный Алексей" }).getByRole("button", { name: "Открыть" }).click();
  await id("adm-result-answers").getByText("штраф: -1").waitFor();
  await screen(admin, "results", `detail-${tag}`);
  assert.equal(await page.getByText("main_case").count(), 0, "служебное слово в ответах");
  await assertRadarLabels(page);
  await id("adm-result-profile").scrollIntoViewIfNeeded();
  await shot(page, `result-profile-${tag}`);
  if (download) {
    const pdf = page.waitForEvent("download");
    await id("adm-result-pdf").click();
    // Имя файла с кириллицей Chromium без локали подменяет, проверяется содержимое.
    assert.equal(readFileSync(await (await pdf).path()).subarray(0, 4).toString(), "%PDF");
  }
  await id("adm-result-delete").click();
  await id("adm-result-confirm").waitFor();
  await shot(page, `result-confirm-${tag}`);
  const writes = admin.writes.length;
  await id("adm-result-keep").click();
  assert.equal(admin.writes.length, writes, "отмена удаления отправила запрос");
  await id("adm-result-back").click();

  for (const name of ["Пробный Алексей", "Пробная Карина"]) await rows.filter({ hasText: name }).locator("input[type=checkbox]").check();
  assert.match(await id("adm-results-compare").innerText(), /Сравнить 2/);
  await id("adm-results-compare").click();
  await id("adm-compare-table").waitFor();
  await page.locator("[data-testid=adm-compare-insights] article").nth(1).waitFor();
  assert.equal(await page.locator(".adm-person").count(), 2);
  const planning = id("adm-compare-table").locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: /^Планирование$/ }) });
  assert.match(await planning.innerText(), /не измерялось/);
  assert.doesNotMatch(await id("adm-compare-table").innerText(), /\b0\.0\b/);
  const karina = page.locator("[data-testid=adm-compare-insights] article").filter({ hasText: "Пробная Карина" });
  assert.doesNotMatch(await karina.locator("ul").first().innerText(), /Планирование/);
  assert.doesNotMatch(await karina.locator("ul").nth(1).innerText(), /Планирование/);
  await screen(admin, "comparison", tag);
  await id("adm-compare-insights").scrollIntoViewIfNeeded();
  await shot(page, `comparison-insights-${tag}`);
  for (const [mode, label] of [["contact", "Отправить письмо"], ["results", "Отправить с PDF"], ["training", "Назначить и уведомить"]]) {
    await page.locator(`[data-testid^=adm-mail-${mode}-]`).first().click();
    await id("mail-dialog").getByRole("button", { name: label }).waitFor();
    await shot(page, `mail-${mode}-${tag}`);
    await page.keyboard.press("Escape");
    await id("mail-dialog").waitFor({ state: "detached" });
  }
  await page.locator("[data-testid^=adm-compare-remove-]").first().click();
  assert.equal(await page.locator(".adm-person").count(), 1);
  await id("adm-compare-clear").click();
  await id("adm-compare-empty").waitFor();
  await id("adm-compare-pick").click();
  await rows.first().waitFor();

  const five = ["Алексей", "Карина", "Борис", "Вера", "Глеб"];
  for (const [index, name] of five.entries()) {
    await rows.filter({ hasText: name }).locator("input[type=checkbox]").check();
    if (index < 2) continue;
    await id("adm-results-compare").click();
    await page.waitForFunction((count) => document.querySelectorAll(".adm-person").length === count
      && !document.querySelector("[data-testid=adm-compare-table]")?.textContent.includes("..."), index + 1);
    await screen(admin, "comparison", `${index + 1}-${tag}`);
    const tight = await page.locator(".adm-person-actions button").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent));
    assert.deepEqual(tight, [], "подпись вылезла из кнопки");
    const widths = await id("adm-compare-table").locator("thead th").evaluateAll((nodes) => nodes.slice(1).map((node) => Math.round(node.getBoundingClientRect().width)));
    assert.ok(Math.max(...widths) - Math.min(...widths) <= 2, `столбцы разной ширины: ${widths}`);
    await id("adm-compare-pick").click();
    await rows.first().waitFor();
  }
  assert.equal(await rows.filter({ hasText: "Дина" }).locator("input[type=checkbox]").isDisabled(), true, "шестой человек попал в сравнение");
  await id("adm-results-compare").click();
  await id("adm-compare-clear").click();
  await id("adm-compare-pick").click();
}

/** Удаление результата — один раз за прогон: база общая. */
async function removeResult(admin) {
  const { page } = admin;
  const rows = page.locator("[data-testid=adm-results] tbody tr");
  await open(page, "results");
  await rows.filter({ hasText: "Пробный Ульян" }).getByRole("button", { name: "Открыть" }).click();
  await page.getByTestId("adm-result-delete").click();
  const answer = page.waitForResponse((r) => r.request().method() === "DELETE" && r.url().includes("/api/admin/results/"));
  await page.getByTestId("adm-result-remove").click();
  assert.ok((await answer).ok(), "удаление результата");
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-results] tbody tr").length === 6);
  await page.waitForTimeout(800);
  // Общий хук до обновления списка успевает снова запросить детали удалённого (так и в прежнем виде).
  const gone = admin.errors.filter((text) => !/404.*\/api\/staff\/results\/7/.test(text));
  admin.errors.splice(0, admin.errors.length, ...gone);
}

async function schedule(admin, tag) {
  const { page } = admin;
  const id = (value) => page.getByTestId(value);
  await open(page, "scenario");
  const rows = page.locator("[data-testid=adm-schedule] tbody tr");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 34, "в ленте дня не все события");
  await screen(admin, "schedule", tag);
  const first = () => rows.first().getAttribute("data-row");
  const before = await first();
  await rows.first().getByRole("button", { name: "Ниже" }).click();
  assert.notEqual(await first(), before, "порядок не изменился");
  await open(page, "dashboard");
  await id("adm-unsaved").waitFor();
  await id("adm-stay").click();
  await id("adm-schedule-discard").click();
  assert.equal(await first(), before, "порядок не вернулся");
  await rows.first().locator("[data-field=decisionDeadlineSeconds]").fill("200");
  await id("adm-schedule-auto").click();
  await open(page, "dashboard");
  await id("adm-leave").click();
  await screen(admin, "dashboard", tag);
}

async function channels(admin, tag) {
  const { page } = admin;
  const id = (value) => page.getByTestId(value);
  const signals = page.locator("[data-testid=adm-signals] button");
  await open(page, "scenario", "email");
  await signals.first().waitFor();
  assert.equal(await signals.count(), 8);
  await screen(admin, "channels", `email-${tag}`);
  const subject = await id("adm-signal-subject").inputValue();
  await id("adm-signal-subject").fill(`${subject} — правка`);
  await signals.nth(1).click();
  await id("adm-unsaved").waitFor();
  await id("adm-stay").click();
  assert.equal(await id("adm-signal-subject").inputValue(), `${subject} — правка`);
  assert.equal((await save(admin, id("adm-signal-save"), "/api/admin/email-cases")).subject, `${subject} — правка`);
  await id("adm-signal-discard").waitFor({ state: "detached" });
  await id("adm-signal-subject").fill(subject);
  await save(admin, id("adm-signal-save"), "/api/admin/email-cases");

  const parts = page.getByRole("group", { name: "Раздел редактора" });
  await parts.getByRole("button", { name: /Ответы/ }).click();
  await screen(admin, "channels", `email-options-${tag}`);
  await assertStyled(id("adm-signal-editor"), "варианты ответа");
  await parts.getByRole("button", { name: "Сроки и звук" }).click();
  await screen(admin, "channels", `email-timing-${tag}`);
  await parts.getByRole("button", { name: "Что увидит участник" }).click();

  // Новое письмо мастером, потом удаление через подтверждение.
  await id("adm-signal-new").click();
  const wizard = page.getByRole("dialog");
  await wizard.locator("input").first().fill(`Проба ${tag}`);
  await assertStyled(page.getByRole("dialog"), "мастер сигнала");
  await assertCentered(page);
  await shot(page, `wizard-${tag}`);
  await wizard.getByRole("button", { name: "Далее" }).click();
  await wizard.getByRole("button", { name: "Далее" }).click();
  await assertCentered(page);
  await shot(page, `wizard-time-${tag}`);
  await save(admin, wizard.getByRole("button", { name: "Создать и сохранить" }), "/api/admin/email-cases");
  await wizard.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-signals] button").length === 9);
  await page.waitForFunction((text) => document.querySelector("[data-testid=adm-signal-subject]")?.value === text, `Проба ${tag}`);
  await id("adm-signal-delete").click();
  await shot(page, `signal-confirm-${tag}`);
  await id("adm-signal-confirm-no").click();
  assert.equal(await signals.count(), 9);
  await id("adm-signal-delete").click();
  await id("adm-signal-confirm-yes").click();
  await page.waitForFunction(() => document.querySelectorAll("[data-testid=adm-signals] button").length === 8);

  await open(page, "messenger");
  await id("adm-signal-message").waitFor();
  await screen(admin, "channels", `messenger-${tag}`);
  await id("adm-chats").click();
  await id("adm-chats-dialog").waitFor();
  await shot(page, `chats-${tag}`);
  await id("adm-chat-new").click();
  await id("adm-chat-name").fill(`Проба ${tag}`);
  await id("adm-chat-members").pressSequentially("Анна, Борис");
  const chat = await save(admin, id("adm-chat-save"), "/api/admin/chats");
  assert.deepEqual(chat.members, ["Анна", "Борис"]);
  await id("adm-chat-delete").click();
  await id("adm-chat-yes").click();
  await id("adm-chats-dialog").getByRole("button", { name: `Проба ${tag}` }).waitFor({ state: "detached" });
  await page.keyboard.press("Escape");

  await open(page, "video");
  await id("adm-signal-situation").waitFor();
  await screen(admin, "channels", `video-${tag}`);
}

async function cases(admin, tag) {
  const { page } = admin;
  const id = (value) => page.getByTestId(value);
  const tiles = page.locator("[data-testid=adm-cases] section");
  await open(page, "scenario", "cases");
  await tiles.first().waitFor();
  assert.equal(await tiles.count(), 14);
  await screen(admin, "cases", tag);

  const second = await tiles.nth(1).getAttribute("data-case");
  await tiles.nth(1).locator(".adm-case-title").click();
  await save(admin, id("adm-case-up"), "/api/admin/cases/reorder");
  await page.waitForFunction((value) => document.querySelector("[data-testid=adm-cases] section")?.dataset.case === value, second);
  await save(admin, id("adm-case-down"), "/api/admin/cases/reorder");
  await page.waitForFunction((value) => document.querySelectorAll("[data-testid=adm-cases] section")[1]?.dataset.case === value, second);

  const first = await tiles.first().getAttribute("data-case");
  await id(`adm-case-open-${first}`).click();
  await id("adm-case-master").waitFor();
  await screen(admin, "cases", `editor-${tag}`);
  await assertStyled(id("adm-case-master"), "карточка кейса");
  if (await page.locator(".adm-editor > .adm-tree").isVisible()) await assertTreeReadable(page.locator(".adm-editor > .adm-tree"));
  const steps = id("adm-case-master").getByRole("button", { name: /^\d\. / });
  const total = await steps.count();
  assert.ok(total >= 5, "этапы мастера не видны");
  for (let index = 0; index < total; index += 1) {
    await steps.nth(index).click();
    await screen(admin, "cases", `step${index + 1}-${tag}`);
    await assertPlainWords(page.locator(".cab-main"), `этап мастера ${index + 1}`);
    await assertStyled(id("adm-case-master"), `этап мастера ${index + 1}`);
  }
  const impact = id("adm-case-impact");
  for (const name of [/Переходы/, /Заполнение/, /Влияние/]) {
    await impact.getByRole("button", { name }).click();
    await impact.scrollIntoViewIfNeeded();
  }
  await shot(page, `cases-impact-${tag}`);
  await id("adm-case-check").click();
  if (await id("adm-case-tree").isVisible()) {
    await id("adm-case-tree").click();
    await id("adm-tree-dialog").locator("svg").first().waitFor();
    await assertTreeReadable(id("adm-tree-dialog"));
    await shot(page, `cases-tree-${tag}`);
    await page.keyboard.press("Escape");
  } else {
    assert.ok(await page.locator(".adm-editor > .adm-tree svg").first().isVisible(), "дерева кейса нет");
  }
  await id("adm-case-flow").click();
  await id("adm-flow-dialog").waitFor();
  // Тексты ответов — данные кейса; проверяются только подписи схемы.
  const labels = await id("adm-flow-dialog").locator(".dns-flow-node-badge, .dns-flow-target").allInnerTexts();
  assert.doesNotMatch(labels.join(" "), /цикл/i, "служебное слово в схеме путей");
  await shot(page, `cases-flow-${tag}`);
  await page.keyboard.press("Escape");
  await id("adm-case-wiki").click();
  await page.getByRole("dialog").getByText("Пошаговая инструкция").waitFor();
  await assertPlainWords(page.getByRole("dialog"), "окно кейса");
  await shot(page, `cases-wiki-${tag}`);
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await id("adm-case-delete").click();
  await shot(page, `cases-confirm-${tag}`);
  const writes = admin.writes.length;
  await id("adm-case-confirm-no").click();
  assert.equal(admin.writes.length, writes, "отмена удаления отправила запрос");
  assert.equal((await save(admin, id("adm-case-save"), "/api/admin/cases")).id, first);

  // Вес кейса сохраняется вместе с кейсом и переживает перезагрузку.
  const storedWeight = async () => (await (await page.request.get(`${admin.base}/api/staff/content`)).json()).settings.caseWeights?.[first] ?? 100;
  await impact.getByRole("button", { name: /Влияние/ }).click();
  const weight = await storedWeight();
  const next = weight === 70 ? 60 : 70;
  await id("adm-case-weight").fill(String(next));
  await id("adm-case-save").click();
  for (let i = 0; (await storedWeight()) !== next && i < 40; i += 1) await page.waitForTimeout(150);
  assert.equal(await storedWeight(), next, "вес кейса не сохранился");
  assert.deepEqual(admin.writes.filter((item) => item.path === "/api/admin/settings").at(-1).body.caseWeights[first], next);
  await page.getByText("Есть несохранённые изменения").waitFor({ state: "detached" });
  await id("adm-case-weight").fill(String(weight));
  await open(page, "dashboard");
  await id("adm-unsaved").waitFor();
  await id("adm-stay").click();
  await save(admin, id("adm-case-save"), "/api/admin/settings");

  await id("adm-case-back").click();
  await id("adm-case-new").click();
  await id("adm-case-master").waitFor();
  await screen(admin, "cases", `new-${tag}`);
  await open(page, "dashboard");
  await id("adm-unsaved").waitFor();
  await id("adm-leave").click();
  await screen(admin, "dashboard", tag);
}

/** Встроенные части прежнего кабинета: крупный текст, скруглённые поля и кнопки. */
async function assertStyled(area, where) {
  const faults = await area.evaluate((root) => [...root.querySelectorAll("*")].flatMap((node) => {
    if (node.closest("svg") || !node.getClientRects().length) return [];
    const style = getComputedStyle(node);
    const own = [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim());
    const name = `${node.tagName} «${(node.textContent || node.getAttribute("aria-label") || "").trim().slice(0, 30)}»`;
    if (own && parseFloat(style.fontSize) < 13.9) return [`мелко ${style.fontSize}: ${name}`];
    if (own && style.textTransform === "uppercase") return [`капс: ${name}`];
    if (node.matches("textarea, select, input:not([type=checkbox],[type=radio],[type=range],[type=file]), button[class*=border]") && parseFloat(style.borderTopLeftRadius) < 12) return [`острый угол: ${name}`];
    return [];
  }));
  assert.deepEqual([...new Set(faults)].slice(0, 8), [], `старый вид внутри нового (${where})`);
}

/** Окно стоит по центру экрана (после окончания анимации). */
async function assertCentered(page) {
  await page.waitForTimeout(400);
  const box = await page.getByRole("dialog").boundingBox();
  const view = page.viewportSize();
  assert.ok(Math.abs(box.x + box.width / 2 - view.width / 2) <= 2 && Math.abs(box.y + box.height / 2 - view.height / 2) <= 2, "окно не по центру");
}

async function assertTreeReadable(area) {
  await area.page().waitForTimeout(400); // окно открывается с увеличением
  const smallest = await area.locator(".dns-master-roadmap-canvas svg").evaluate((svg) => Math.min(...[...svg.querySelectorAll("text")].map((node) => Number(node.getAttribute("font-size")) * svg.getScreenCTM().a)));
  assert.ok(smallest >= 11.9, `строки дерева ${smallest.toFixed(1)} px`);
}

/** Служебные слова на экране нового вида не видны (тексты самих кейсов не в счёт). */
async function assertPlainWords(area, where) {
  const text = (await area.innerText()).replace(/(^|\n)[^\n]*(одним циклом|цикл приёмки|цикл продаж)[^\n]*/gi, "");
  const found = text.match(/[^\n]{0,30}([Цц]икл|[Сс]тудент|Плей|main_case|НАДО|ФАКТ)[^\n]{0,30}/);
  assert.equal(found?.[0], undefined, `служебное слово (${where})`);
}

/** Расписание и письмо канала: прежний и новый вид шлют одни и те же тела. */
async function sameContent(browser, base) {
  const sent = [];
  for (const size of [[1000, 700], SIZES[1]]) {
    const fresh = size[0] >= 1024;
    const admin = await adminPage(browser, base, size, "dark");
    const { page } = admin;
    const posted = [];
    await page.route((url) => url.pathname.startsWith("/api/admin/"), (route) => {
      const request = route.request();
      if (request.method() === "GET") return route.continue();
      posted.push({ method: request.method(), path: new URL(request.url()).pathname, body: request.postDataJSON() });
      const body = request.postDataJSON();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ id: body?.id }) });
    });
    const oldNav = (name) => page.locator(".dns-admin-structure-nav").getByRole("button", { name }).click();
    const count = async (n) => { for (let i = 0; posted.length < n && i < 200; i += 1) await page.waitForTimeout(100); assert.equal(posted.length, n); };
    if (fresh) {
      await open(page, "scenario");
      await page.locator("[data-testid=adm-schedule] tbody tr").first().locator("[data-field=decisionDeadlineSeconds]").fill("200");
      await page.getByTestId("adm-schedule-save").click();
    } else {
      await oldNav("Расписание");
      await page.locator(".dns-admin-shell").getByText("Срок решения, сек").first().locator("xpath=..").locator("input").fill("200");
      await page.getByRole("button", { name: "Сохранить расписание" }).click();
    }
    await count(34);
    await page.waitForTimeout(800);
    if (fresh) {
      await open(page, "email");
      await page.getByTestId("adm-signal-save").click();
      await count(35);
      await page.getByTestId("adm-signal-delete").click();
      await page.getByTestId("adm-signal-confirm-yes").click();
    } else {
      await oldNav("Каналы");
      await page.getByRole("button", { name: "Сохранить", exact: true }).click();
      await count(35);
      await page.waitForTimeout(800);
      await page.getByRole("button", { name: "Удалить", exact: true }).last().click();
    }
    await count(36);
    await page.waitForTimeout(800);
    if (fresh) {
      await open(page, "cases");
      await page.locator("[data-testid^=adm-case-open-]").first().click();
      await page.getByTestId("adm-case-save").click();
    } else {
      await oldNav("Кейсы");
      await page.locator(".dns-admin-case-list-main").first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Сохранить", exact: true }).click();
    }
    await count(37);
    assert.deepEqual(admin.errors, [], admin.errors.join("\n"));
    sent.push(posted);
    await admin.context.close();
  }
  const strip = (value) => JSON.parse(JSON.stringify(value, (key, item) => (key === "updatedAt" ? undefined : item)));
  assert.equal(sent[0][0].body.timing.decisionDeadlineSeconds, 200);
  assert.deepEqual(strip(sent[1]), strip(sent[0]), "расписание или каналы расходятся с прежним видом");
}

/** Подписи радара целиком внутри своей панели. */
async function assertRadarLabels(page) {
  const outside = await page.locator(".adm-radar").evaluate((box) => {
    const frame = box.getBoundingClientRect();
    return [...box.querySelectorAll(".recharts-polar-angle-axis text")]
      .filter((node) => { const r = node.getBoundingClientRect(); return r.left < frame.left - 1 || r.right > frame.right + 1; })
      .map((node) => node.textContent);
  });
  assert.deepEqual(outside, [], "подписи радара за краем");
}

/**
 * Письма трёх видов и удаление результата: прежний и новый вид шлют одно и то же.
 * Ответ сервера подменяется, поэтому письма не уходят и база не меняется.
 */
async function sameRequests(browser, base) {
  const sent = [];
  for (const size of [[1000, 700], SIZES[1]]) {
    const fresh = size[0] >= 1024;
    const admin = await adminPage(browser, base, size, "dark");
    const { page } = admin;
    await page.route((url) => url.pathname.startsWith("/api/staff/mail/") || url.pathname.startsWith("/api/admin/results/"),
      (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
    page.on("dialog", (dialog) => dialog.accept());
    const oldNav = (name) => page.locator(".dns-admin-structure-nav").getByRole("button", { name }).click();
    if (fresh) {
      await open(page, "results");
      await page.locator("[data-testid=adm-results] tbody tr").filter({ hasText: "Алексей" }).locator("input[type=checkbox]").check();
      await page.getByTestId("adm-results-compare").click();
    } else {
      await oldNav("Сравнение");
      await page.getByRole("button", { name: "Очистить" }).click();
      await page.locator("label").filter({ hasText: "Пробный Алексей" }).locator("input[type=checkbox]").check();
    }
    const mails = [];
    for (const [mode, oldTitle, cta, fill] of [
      ["contact", "Связаться с участником", "Отправить письмо", [["Сообщение", "Приходите на разбор"]]],
      ["results", "Отправить отчёт на почту", "Отправить с PDF", [["Комментарий к результатам", "Хорошая смена"]]],
      ["training", "Назначить обучение", "Назначить и уведомить", [["Дата обучения", "2027-01-15"], ["Комментарий (необязательно)", "Зал 2"]]],
    ]) {
      const opener = fresh ? page.locator(`[data-testid^=adm-mail-${mode}-]`).first() : page.getByTitle(oldTitle).first();
      await page.waitForFunction(() => !document.body.textContent.includes("Загрузка деталей"));
      await opener.click();
      const dialog = page.getByRole("dialog");
      for (const [label, value] of fill) await dialog.locator("label").filter({ hasText: label }).locator("input, textarea").fill(value);
      const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname.startsWith("/api/staff/mail/"));
      await dialog.getByRole("button", { name: cta }).click();
      const posted = await request;
      mails.push({ path: new URL(posted.url()).pathname, body: posted.postDataJSON() });
      await dialog.getByRole("button", { name: "Готово" }).click();
      await dialog.waitFor({ state: "detached" });
    }
    const removal = page.waitForRequest((r) => r.method() === "DELETE");
    if (fresh) {
      await open(page, "passes");
      await page.locator("[data-testid=adm-results] tbody tr").filter({ hasText: "Карина" }).getByRole("button", { name: "Открыть" }).click();
      await page.getByTestId("adm-result-delete").click();
      await page.getByTestId("adm-result-remove").click();
    } else {
      await oldNav("Результаты");
      await page.getByRole("button", { name: /Пробная Карина/ }).click();
      await page.getByRole("button", { name: "Удалить" }).click();
    }
    const removed = await removal;
    sent.push({ mails, removed: new URL(removed.url()).pathname });
    assert.deepEqual(admin.errors, [], admin.errors.join("\n"));
    await admin.context.close();
  }
  const [before, after] = sent;
  assert.equal(before.mails.length, 3);
  assert.equal(before.mails[0].body.to, "proba0@example.test");
  assert.equal(before.mails[2].body.trainingDate, "2027-01-15");
  // Дата внутри PDF — момент формирования, она у двух прогонов своя.
  const strip = (value) => JSON.parse(JSON.stringify(value, (key, item) => (key === "generatedAt" || key === "exportedAt" ? undefined : item)));
  assert.deepEqual(strip(after), strip(before), "письма или удаление расходятся с прежним видом");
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
        if (process.env.STEP) {
          await newView(browser, server.base);
          continue;
        }
        await oldView(browser, server.base, [1000, 700], "narrow");
        await sameSettings(browser, server.base);
        await sameRequests(browser, server.base);
        await sameContent(browser, server.base);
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
