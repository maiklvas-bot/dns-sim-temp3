// Приёмка нового вида кабинетов (вход и итоги): production-сборка с боевым CSP, STORE_SCENE=on и off.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки. База временная, вне репозитория.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

const adminPassword = "CabinetAcceptanceAdmin!123";

async function startServer(storeScene) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "dns-cab-"));
  const env = {
    ...process.env,
    SQLITE_PATH: path.join(dir, "cab.db"),
    SESSION_SECRET: "cabinet-acceptance-session-secret-000000000",
    ADMIN_PASSWORD: adminPassword,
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
  let child = await boot();
  return {
    base,
    // Смены в памяти сервера не переживают перезапуск без файла live-сессий, отчёты в базе остаются.
    async restartWithoutLive() {
      await new Promise((resolve) => { child.once("exit", resolve); child.kill("SIGTERM"); });
      rmSync(path.join(dir, "live-sessions.json"), { force: true });
      child = await boot();
    },
    stop: () => { child.kill("SIGTERM"); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); },
  };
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
    // Отказ выгрузки, который сценарий подстроил сам.
    if (expected.some(([, code]) => code === 500) && /(PDF|Excel) export failed/.test(message.text())) return;
    // Обрыв отправки решения сценарий тоже подстраивает сам.
    if (expected.some(([part]) => part === "/decide") && message.text().startsWith("Failed to send decision")) return;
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

/**
 * Контраст строки к тому, что под ней на самом деле (фото, свечение, стекло):
 * текст прячется, фон снимается с экрана, берётся худший пиксель.
 */
async function contrast(page, probe, locator) {
  const color = await locator.evaluate((node) => {
    const value = getComputedStyle(node).color;
    node.dataset.probe = "1";
    node.style.setProperty("color", "transparent", "important");
    node.style.setProperty("text-decoration-color", "transparent", "important");
    for (const icon of node.querySelectorAll("svg")) icon.style.visibility = "hidden";
    return value;
  });
  await page.waitForTimeout(250);
  const png = await page.screenshot({ clip: await locator.boundingBox() });
  await locator.evaluate((node) => {
    node.style.removeProperty("color");
    node.style.removeProperty("text-decoration-color");
    for (const icon of node.querySelectorAll("svg")) icon.style.visibility = "";
  });
  return probe.evaluate(async ({ data, color }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const luminance = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ink = luminance(color.match(/[\d.]+/g).slice(0, 3).map(Number));
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let worst = 21;
    for (let i = 0; i < pixels.length; i += 4) {
      const back = luminance([pixels[i], pixels[i + 1], pixels[i + 2]]);
      worst = Math.min(worst, (Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05));
    }
    return Math.round(worst * 100) / 100;
  }, { data: png.toString("base64"), color });
}

/** Экран входа участника: текст владельца, подпись кода и одна ширина у кода и ряда с почтой. */
async function assertWelcome(page, where) {
  assert.equal(await page.locator(".cab-join-main h1").innerText(), "Рабочая Симуляция", `заголовок, ${where}`);
  assert.equal(await page.locator(".cab-join-main > p").innerText(), "Ты в роли руководителя, тебя ждут интересные задачи и атмосфера рабочего пространства.", `пояснение, ${where}`);
  assert.equal(await page.getByLabel("Код от оценщика").getAttribute("data-testid"), "student-live-access-code", `подпись кода, ${where}`);
  const box = (selector) => page.locator(selector).boundingBox();
  const [title, code, row, field, button] = await Promise.all([".cab-join-main h1", ".cab-code", ".cab-join-main form .cab-row", ".cab-join-main .cab-field", ".cab-join-main .cab-primary"].map(box));
  assert.ok(title.height < 80, `заголовок не в одну строку, ${where}`);
  assert.ok(Math.abs(code.x - row.x) < 1 && Math.abs(code.x + code.width - button.x - button.width) < 1, `код и ряд с почтой разной ширины, ${where}`);
  assert.equal(field.height, button.height, `высота почты и кнопки, ${where}`);
}

/** Вход и служебный вход целиком в окне: без прокрутки, нижние строки видны, мелкого текста нет. */
async function assertOneWindow(page, where) {
  const found = await page.evaluate(() => {
    const bad = [];
    const body = document.querySelector(".cab-join-body");
    for (const node of [document.documentElement, body]) {
      if (node.scrollHeight > node.clientHeight) bad.push(`высота ${node.scrollHeight}>${node.clientHeight}`);
      if (node.scrollWidth > node.clientWidth) bad.push(`ширина ${node.scrollWidth}>${node.clientWidth}`);
    }
    for (const node of body.querySelectorAll(".cab-row > .cab-btn, :scope > small, .dns-product-footer > *, .cab-join-main")) {
      const box = node.getBoundingClientRect();
      if (box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth) bad.push(`не виден целиком: ${node.textContent.slice(0, 20)}`);
    }
    for (const node of body.querySelectorAll("*")) {
      const text = [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim());
      if (text && parseFloat(getComputedStyle(node).fontSize) < 12) bad.push(`мельче 12px: ${node.textContent.slice(0, 20)}`);
    }
    return bad;
  });
  assert.deepEqual(found, [], `вход не в одно окно, ${where}`);
}

async function oneWindowScreens(browser, base) {
  for (const [width, height] of [[1024, 600], [1366, 600], [1366, 650], [1536, 740], [1827, 852], [1920, 950]]) {
    for (const theme of THEMES) {
      const tag = `${width}x${height} ${theme}`;
      const { context, page, errors, expected } = await openPage(browser, { width, height }, theme);
      expected.push(["/api/zrd/match/join", 404], ["/api/live-sessions/join", 404], ["/api/staff/login", 401]);
      for (const route of ["/", "/student"]) {
        await page.goto(`${base}/#${route}`);
        await page.getByTestId("student-live-access-code").waitFor();
        await page.evaluate(() => document.fonts.ready);
        await assertOneWindow(page, `${route} ${tag}`);
        await page.getByTestId("student-live-access-code").fill("zzzzzz");
        await page.getByTestId("student-join-live-session").click();
        await page.getByText("Код не найден").waitFor();
        await assertOneWindow(page, `${route} с ошибкой ${tag}`);
        await shot(page, `window${route === "/" ? "-home" : "-student"}-${width}x${height}-${theme}`);
      }
      await page.goto(`${base}/#/staff-login`);
      await page.getByTestId("staff-login-username").waitFor();
      await assertOneWindow(page, `служебный вход ${tag}`);
      await assertStaffStyle(page, tag);
      await page.getByTestId("staff-login-username").fill(`no-such-${width}x${height}-${theme}`);
      await page.getByTestId("staff-login-password").fill("wrong-password-123");
      await page.getByTestId("staff-login-submit").click();
      await page.locator(".cab-join-main [role=alert]").waitFor();
      await assertOneWindow(page, `служебный вход с ошибкой ${tag}`);
      await assertStaffStyle(page, `с ошибкой ${tag}`);
      await shot(page, `window-staff-${width}x${height}-${theme}`);
      assert.deepEqual(errors, [], `ошибки страницы, вход ${tag}`);
      await context.close();
    }
  }
  // Очень низкое окно: полосы нет, но до подвала доходят колесом и клавиатурой.
  const { context, page } = await openPage(browser, { width: 1024, height: 360 }, "dark");
  await page.goto(`${base}/#/student`);
  await page.getByTestId("student-live-access-code").waitFor();
  const body = page.locator(".cab-join-body");
  assert.equal(await body.evaluate((node) => node.offsetWidth - node.clientWidth), 0, "на низком окне видна полоса прокрутки");
  await body.hover();
  await page.mouse.wheel(0, 2000);
  await page.waitForFunction(() => { const node = document.querySelector(".cab-join-body"); return node.scrollTop > 0 && node.scrollTop + node.clientHeight >= node.scrollHeight - 1; });
  await body.evaluate((node) => { node.scrollTop = 0; });
  await page.getByTestId("student-live-access-code").focus();
  const staff = page.getByRole("button", { name: "Служебный вход" });
  for (let step = 0; step < 12 && !(await staff.evaluate((node) => node === document.activeElement)); step += 1) await page.keyboard.press("Tab");
  const box = await staff.boundingBox();
  assert.ok(box.y >= 0 && box.y + box.height <= 360, "клавиатурой нижние ссылки недостижимы");
  await context.close();
}

/** Служебный вход оформлен как вход участника: лёгкие надписи, та же ширина карточки, общий левый край. */
async function assertStaffStyle(page, where) {
  const found = await page.evaluate(() => {
    const bad = [];
    const card = document.querySelector(".cab-join-main").getBoundingClientRect();
    const title = document.querySelector(".cab-join-main h1").getBoundingClientRect();
    if (title.height >= 80) bad.push("заголовок не в одну строку");
    if (Math.abs(card.width - Math.min(640, document.querySelector(".cab-join-body").clientWidth - card.left - parseFloat(getComputedStyle(document.querySelector(".cab-join-body")).paddingRight))) > 1) bad.push(`ширина карточки ${card.width}`);
    for (const node of document.querySelectorAll(".cab-join-body > small, .cab-join-body .dns-product-footer > :first-child")) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const left = range.getClientRects()[0].left;
      if (Math.abs(left - card.left) > 1) bad.push(`левый край ${node.textContent.slice(0, 20)}: ${left} и ${card.left}`);
    }
    for (const node of document.querySelectorAll(".cab-join-body h1, .cab-join-body p, .cab-join-body button, .cab-join-body label > span, .cab-join-body input, .cab-join-body small, .cab-join-body p b")) {
      if (getComputedStyle(node).fontWeight !== "400") bad.push(`жирное: ${node.textContent.slice(0, 20)}`);
    }
    return bad;
  });
  assert.deepEqual(found, [], `служебный вход, ${where}`);
}

/** Строки под карточкой входа лежат прямо на фоне — каждая не ниже 4,5:1; фон доходит до краёв. */
async function assertReadable(page, browser, where) {
  const probe = await browser.newPage();
  const low = [];
  const lines = page.locator(".cab-join-body > small, .cab-join-body .dns-product-footer > *, .cab-join-body > .cab-row > .cab-btn");
  for (let index = 0; index < await lines.count(); index += 1) {
    const line = lines.nth(index);
    if (!(await line.isVisible())) continue;
    const ratio = await contrast(page, probe, line);
    if (ratio < 4.5) low.push(`${(await line.innerText()).slice(0, 30)}: ${ratio}`);
  }
  await probe.close();
  assert.deepEqual(low, [], `контраст ниже 4,5:1, ${where}`);
  const photo = await page.locator(".cab-scene img").boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(photo.x <= 0 && photo.y <= 0 && photo.x + photo.width >= width && photo.y + photo.height >= height, `фото не доходит до краёв, ${where}: ${JSON.stringify(photo)}`);
}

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
      if (scene === "on") {
        await assertWelcome(page, `главная ${tag}`);
        await assertReadable(page, browser, `главная ${tag}`);
      }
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
        await closeDialog(page);
      }

      await page.goto(`${base}/#/student`);
      await page.getByTestId("student-live-access-code").waitFor();
      assert.equal(await page.getByTestId("cab2").count(), scene === "on" ? 1 : 0, `вид /student при STORE_SCENE=${scene}`);
      assert.equal(await page.getByTestId("back-to-role-select").count(), 1, "на /student нет возврата на главную");
      if (scene === "on") {
        await assertNoSideScroll(page, `/student ${tag}`);
        await shot(page, `student-${tag}`);
        await assertReadable(page, browser, `/student ${tag}`);
      }
      await page.getByTestId("back-to-role-select").click();
      await page.waitForURL(/#\/$/);

      await page.goto(`${base}/#/staff-login`);
      if (scene === "on") {
        const evaluator = page.getByRole("tab", { name: "Оценщик" });
        await evaluator.press("ArrowRight");
        const admin = page.getByRole("tab", { name: "Администратор" });
        assert.equal(await admin.getAttribute("aria-selected"), "true", "роли: стрелка вправо");
        await admin.press("ArrowRight");
        assert.equal(await evaluator.getAttribute("aria-selected"), "true", "роли: по кругу");
      }
      await page.getByTestId("staff-login-submit").click();
      await page.getByText("Введите логин и пароль").waitFor();
      expected.push(["/api/staff/login", 401]);
      await page.getByTestId("staff-login-username").fill("evaluator");
      await page.getByTestId("staff-login-password").fill("wrong-password");
      await page.getByTestId("staff-login-submit").click();
      await page.getByRole("alert").waitFor();
      await assertNoSideScroll(page, `служебный вход ${tag}`);
      await shot(page, `login-${tag}`);
      if (scene === "on") await assertReadable(page, browser, `служебный вход ${tag}`);
      await page.getByTestId("staff-login-password").fill(password);
      await page.getByTestId("staff-login-submit").click();
      await page.waitForURL(/#\/evaluator/);
      assert.deepEqual(errors, [], `вход ${tag}`);
      await context.close();
    }
  }
}

/** Смена на двух мониторах: пара решений и один вызов, затем досрочное завершение. */
async function openShift(browser, base, name) {
  const login = await browser.newContext();
  const auth = await login.request.post(`${base}/api/staff/login`, { data: { role: "evaluator", username: "evaluator", password } });
  assert.ok(auth.ok(), `вход оценщика: ${auth.status()}`);
  const { csrfToken } = await auth.json();
  const created = await login.request.post(`${base}/api/live-sessions`, {
    headers: { Origin: base, "X-CSRF-Token": csrfToken },
    data: {
      assessorName: "Оценщик", participantName: name, manualSelection: true, timeLimit: 30, speedMultiplier: 5,
      selectedCaseIds: ["CASE-03", "CASE-07", "CASE-02", "CASE-06", "CASE-01"],
      enabledChannels: { audio: true, email: true, messenger: true, video: true },
    },
  });
  assert.ok(created.ok(), `сессия: ${created.status()} ${await created.text()}`);
  const config = await created.json();
  const staffState = await login.storageState();
  await login.close();

  const player = await openPage(browser, { width: 1920, height: 950 }, "dark");
  const { page, expected } = player;
  // Вход по коду живой смены сначала пробует матч ЗРД: 404 там ожидаем.
  expected.push(["/api/zrd/match/join", 404]);
  await page.goto(`${base}/#/`);
  await page.getByTestId("student-live-access-code").fill(config.accessCode);
  await page.getByTestId("student-participant-email").fill("probe@example.com");
  await page.getByTestId("student-join-live-session").click();
  await page.getByTestId("desk-start").click({ timeout: 90_000 });

  return { ...player, staffState, csrfToken };
}

async function playShift(browser, base, name) {
  const player = await openShift(browser, base, name);
  const { page } = player;
  const id = (value) => page.getByTestId(value);
  let decisions = 0;
  let calls = 0;
  const deadline = Date.now() + 240_000;
  while ((decisions < 3 || calls < 1) && Date.now() < deadline) {
    await page.waitForTimeout(400);
    if (await id("desk-call").isVisible()) {
      await id(calls === 0 ? "call-message-0" : "call-answer").click();
      calls += 1;
      await page.waitForTimeout(600);
      continue;
    }
    if ((await id("desk-front-2").getAttribute("aria-pressed")) !== "true") {
      await id("desk-front-2").click();
      await page.waitForTimeout(800);
    }
    if ((await id("option-0").isVisible()) && (await id("option-0").isEnabled())) {
      await id("option-0").click();
      await id("desk-send").click();
      await id("desk-sent").waitFor();
      decisions += 1;
      await id("desk-next").click();
      continue;
    }
    const task = page.locator(".sd-task:not([disabled])").first();
    if (await task.isVisible()) await task.click({ timeout: 2000 }).catch(() => undefined);
  }
  assert.ok(decisions >= 2 && calls >= 1, `за смену: решений ${decisions}, вызовов ${calls}`);
  if (await id("desk-call").isVisible()) await id("call-message-0").click();
  await id("button-end").click();
  await id("desk-finish-confirm").click();
  await page.waitForFunction(() => { const b = document.querySelector("[data-testid=desk-results]"); return b && !b.disabled; }, null, { timeout: 60_000 });
  await id("desk-results").click();
  await page.waitForURL(/#\/results/);
  await id("cab2").waitFor();
  return player;
}

/** Ответ на последнее решение не дошёл: итога нет, есть «Отправляем…» и «Повторить». */
async function lostDecision(browser, base) {
  const { page, errors, expected, context } = await openShift(browser, base, "Обрыв Связи");
  const id = (value) => page.getByTestId(value);
  expected.push(["/decide", 0]);
  await page.route("**/decide", (route) => route.abort());
  const deadline = Date.now() + 120_000;
  for (;;) {
    assert.ok(Date.now() < deadline, "за смену не появилось решение");
    await page.waitForTimeout(400);
    if (await id("desk-call").isVisible()) { await id("call-message-0").click(); continue; }
    if ((await id("desk-front-2").getAttribute("aria-pressed")) !== "true") { await id("desk-front-2").click(); continue; }
    if ((await id("option-0").isVisible()) && (await id("option-0").isEnabled())) {
      await id("option-0").click();
      await id("desk-send").click();
      break;
    }
    const task = page.locator(".sd-task:not([disabled])").first();
    if (await task.isVisible()) await task.click({ timeout: 2000 }).catch(() => undefined);
  }
  await page.getByTestId("link-problem").first().waitFor({ timeout: 30_000 });
  await page.evaluate(() => { location.hash = "#/results"; });
  await id("cab2").waitFor();
  await page.getByText("Отправляем…").waitFor();
  assert.equal(await page.getByRole("tab").count(), 0, "итог показан до приёма последнего выбора");
  const retry = id("link-problem-action");
  await retry.waitFor();
  assert.equal(await retry.innerText(), "Повторить");
  // Кнопка чужого компонента сохраняет свою заливку внутри нового вида.
  assert.notEqual(await retry.evaluate((node) => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)", "«Повторить» без заливки");
  await shot(page, "res-participant-sending");
  // «Повторить» отправляет ответ сразу; связь ещё не вернулась, поэтому итога по-прежнему нет.
  await Promise.all([page.waitForRequest("**/decide", { timeout: 2_000 }), retry.click()]);
  await page.unroute("**/decide");
  // Связь вернулась: тот же ответ уходит повторной отправкой, и открывается итог.
  await page.getByRole("tab", { name: "Вывод" }).waitFor({ timeout: 60_000 });
  assert.deepEqual(errors, [], "обрыв ответа на последнее решение");
  await context.close();
}

const TABS = ["Вывод", "Компетенции", "Решения", "Магазин и сроки", "План развития"];

/** Выгрузка из того вида, что открыт: тело запроса и скачанный файл. */
async function download(page, button, endpoint) {
  // PDF собирает отдельный процесс Python: на занятой машине это долго.
  const answered = page.waitForResponse((item) => item.url().endsWith(endpoint), { timeout: 90_000 }).then(async (item) => {
    assert.ok(item.ok(), `${endpoint}: ${item.status()} ${await item.text()}`);
  });
  const downloaded = page.waitForEvent("download", { timeout: 90_000 });
  downloaded.catch(() => undefined);
  const [request] = await Promise.all([
    page.waitForRequest((item) => item.url().endsWith(endpoint), { timeout: 90_000 }),
    answered,
    page.getByTestId(button).click(),
  ]);
  const file = await downloaded;
  const body = request.postDataJSON();
  // Время выгрузки в отчёте своё у каждого запроса.
  delete body.retestDate;
  for (const row of body.sheets?.[0]?.rows ?? []) if (row[0] === "Дата и время завершения") row[1] = "";
  const content = readFileSync(await file.path());
  return { body, name: file.suggestedFilename(), size: content.length, head: content.subarray(0, 4).toString("latin1") };
}

/**
 * Узкое окно переключает ту же страницу на старый вид, поэтому выгрузки и тексты
 * сравниваются на одних и тех же данных.
 */
async function compareViews(page, where, staff) {
  const newPdf = await download(page, "button-export-pdf", "/api/export-pdf");
  const newXlsx = await download(page, "button-export-excel", "/api/export-xlsx");
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.getByTestId("cab2").waitFor({ state: "detached" });
  await page.getByTestId("tab-results").click();
  const oldText = await page.locator(".dns-page-frame").innerText();
  const oldPdf = await download(page, "button-export-pdf", "/api/export-pdf");
  const oldXlsx = await download(page, "button-export-excel", "/api/export-xlsx");
  await page.getByTestId("tab-preview").click();
  const oldPreview = await page.locator(".dns-page-frame").innerText();
  await page.setViewportSize({ width: 1920, height: 950 });
  await page.getByTestId("cab2").waitFor();
  assert.deepEqual(newPdf.body, oldPdf.body, `PDF: запрос отличается от старого вида, ${where}`);
  assert.deepEqual(newXlsx.body, oldXlsx.body, `Excel: запрос отличается от старого вида, ${where}`);
  assert.equal(newPdf.head, "%PDF", `PDF не скачался, ${where}`);
  assert.equal(newXlsx.head.slice(0, 2), "PK", `Excel не скачался, ${where}`);
  assert.equal(newPdf.name, oldPdf.name);
  assert.equal(newXlsx.name, oldXlsx.name);

  // Всё названное в старом виде есть в новом (вкладки вместе или предпросмотр).
  const texts = [];
  for (let index = 0; index < TABS.length; index += 1) {
    await page.getByRole("tab", { name: TABS[index] }).click();
    texts.push(await page.locator(".cab-main").innerText());
    if (index === 4) {
      const picks = page.locator(".cab-split .cab-tile[aria-pressed]");
      for (let item = 1; item < await picks.count(); item += 1) {
        await picks.nth(item).click();
        texts.push(await page.locator(".cab-main").innerText());
      }
    }
  }
  const tabsText = texts.join("\n").toLowerCase();
  await page.getByTestId("tab-preview").click();
  const previewText = (await page.locator(".cab-main").innerText()).toLowerCase();
  const names = (await page.locator("[data-testid=results-preview] [data-testid^=dev-plan-] h2").allInnerTexts()).length;
  const { body } = newPdf;
  const needed = [
    body.verdict.level, body.verdict.description,
    ...body.decisions.flatMap((item) => [item.caseTitle, item.optionText]),
    ...body.patterns.flatMap((item) => [item.value]),
  ].map((value) => String(value).toLowerCase());
  for (const value of needed) {
    assert.ok(tabsText.includes(value), `во вкладках нет «${value}», ${where}`);
    assert.ok(previewText.includes(value), `в предпросмотре нет «${value}», ${where}`);
  }
  const plans = (oldPreview.match(/целевое состояние через 3 месяца/gi) || []).length;
  assert.equal(names, plans, `планов развития: ${names} против ${plans} в старом виде, ${where}`);
  for (const word of ["штраф за срок", "сработавшие сроки", "журнал звонков", "написать участнику"]) {
    const inOld = oldText.toLowerCase().includes(word);
    assert.ok(!inOld);
    if (!staff) assert.ok(!(tabsText + previewText).includes(word), `участнику показано лишнее: ${word}`);
  }
}

/** Отказ сервера при выгрузке показывается строкой, кнопка снова доступна. */
async function exportErrors(page, expected) {
  await page.getByRole("tab", { name: "Вывод" }).click();
  for (const [endpoint, button] of [["/api/export-pdf", "button-export-pdf"], ["/api/export-xlsx", "button-export-excel"]]) {
    const message = `Отказ ${endpoint}`;
    expected.push([endpoint, 500]);
    await page.route(`**${endpoint}`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: message, message }) }));
    await page.getByTestId(button).click();
    // Строка отказа называет именно эту выгрузку: прежняя строка другой кнопки не в счёт.
    await page.locator(".cab-note-bad[role=alert]").filter({ hasText: message }).waitFor();
    assert.equal(await page.getByTestId(button).isEnabled(), true, `кнопка ${button} осталась занятой`);
    await shot(page, `res-error-${button}`);
    await page.unroute(`**${endpoint}`);
  }
}

/** Узкое окно подменяет вид: вкладка, выбранный план и черновик письма обязаны пережить переход туда и обратно. */
async function keepsStateOnResize(page) {
  const resize = async (width) => {
    await page.setViewportSize({ width, height: 950 });
    await page.getByTestId("cab2").waitFor({ state: width < 1024 ? "detached" : "attached" });
  };
  await page.getByRole("tab", { name: "План развития" }).click();
  const picks = page.locator(".cab-split .cab-tile[aria-pressed]");
  assert.ok(await picks.count() > 1, "для проверки нужно два плана");
  await picks.nth(1).click();
  await page.getByRole("button", { name: "Написать участнику" }).click();
  await page.getByRole("button", { name: "Письмо", exact: true }).click();
  const message = page.getByTestId("mail-dialog").locator("textarea");
  await message.fill("Черновик, который нельзя потерять");
  await resize(1000);
  assert.equal(await message.inputValue(), "Черновик, который нельзя потерять", "черновик письма в узком окне");
  await resize(1920);
  assert.equal(await message.inputValue(), "Черновик, который нельзя потерять", "черновик письма после возврата");
  await page.getByRole("button", { name: "Отмена" }).click();
  assert.equal(await page.getByRole("tab", { name: "План развития" }).getAttribute("aria-selected"), "true", "вкладка после смены ширины");
  assert.equal(await picks.nth(1).getAttribute("aria-pressed"), "true", "выбранный план после смены ширины");

  // Вкладки с клавиатуры: стрелки, Home и End, содержимое связано с вкладкой.
  await page.getByRole("tab", { name: "План развития" }).press("Home");
  const first = page.getByRole("tab", { name: "Вывод" });
  assert.equal(await first.getAttribute("aria-selected"), "true", "Home");
  await first.press("ArrowRight");
  const second = page.getByRole("tab", { name: "Компетенции" });
  assert.equal(await second.getAttribute("aria-selected"), "true", "стрелка вправо");
  assert.ok(await second.evaluate((node) => node === document.activeElement), "фокус не перешёл на вкладку");
  assert.equal(await page.getByRole("tabpanel").getAttribute("aria-labelledby"), await second.getAttribute("id"), "панель не связана с вкладкой");
  await second.press("ArrowLeft");
  await first.press("End");
  assert.equal(await page.getByRole("tab", { name: "План развития" }).getAttribute("aria-selected"), "true", "End");
}

async function walkResults(page, label) {
  for (const [width, height] of SIZES) {
    for (const theme of THEMES) {
      await page.setViewportSize({ width, height });
      const current = await page.evaluate(() => localStorage.getItem("dns-simcenter-theme"));
      if (current !== theme) {
        const toggle = page.getByTestId("cab-menu-theme");
        if (await toggle.count()) await toggle.click();
        else {
          await page.evaluate((value) => localStorage.setItem("dns-simcenter-theme", value), theme);
          await page.reload();
          await page.getByTestId("cab2").waitFor();
        }
      }
      const tag = `${label}-${width}-${theme}`;
      for (let index = 0; index < TABS.length; index += 1) {
        await page.getByRole("tab", { name: TABS[index] }).click();
        await assertNoSideScroll(page, `${tag}, ${TABS[index]}`);
        await shot(page, `res-${tag}-${index}`);
        if (index === 1 && theme === "light") {
          // Зашитые под тёмный фон жёлтый и зелёный на светлом не читаются: их здесь быть не должно.
          const bright = await page.locator(".cab-radar *").evaluateAll((nodes) => [...new Set(nodes.flatMap((node) => {
            const style = getComputedStyle(node);
            return [style.color, style.fill, style.stroke, style.backgroundColor, style.backgroundImage]
              .filter((value) => /rgb\((255, 179, 0|0, 200, 83)\)/.test(value));
          }))]);
          assert.deepEqual(bright, [], `диаграмма в светлой теме, ${tag}`);
        }
        if (index === 1 && shots) {
          await page.locator(".cab-radar").scrollIntoViewIfNeeded();
          await shot(page, `res-${tag}-radar`);
        }
      }
      await page.getByTestId("tab-preview").click();
      await assertNoSideScroll(page, `${tag}, предпросмотр`);
      await shot(page, `res-${tag}-preview`);
    }
  }
  await page.setViewportSize({ width: 1920, height: 950 });
}

/** Вход оценщика формой: так в браузере появляется токен для изменяющих запросов. */
async function staffPage(browser, base, size, theme = "dark") {
  const staff = await openPage(browser, size, theme);
  await staff.page.goto(`${base}/#/staff-login`);
  await staff.page.getByTestId("staff-login-username").fill("evaluator");
  await staff.page.getByTestId("staff-login-password").fill(password);
  await staff.page.getByTestId("staff-login-submit").click();
  await staff.page.waitForURL(/#\/evaluator/);
  return staff;
}

/** Тела запросов на создание: по ним сравниваются старый и новый вид. */
function collect(page, endpoint) {
  const bodies = [];
  page.on("request", (request) => { if (request.method() === "POST" && new URL(request.url()).pathname === endpoint) bodies.push(request.postDataJSON()); });
  return bodies;
}

const slide = async (slider, steps) => {
  await slider.focus();
  for (let step = 0; step < steps; step += 1) await slider.press("ArrowRight");
};

/** Трое участников: копия настроек, ручной состав и лёгкий режим — одни и те же действия в двух видах. */
async function launchOld(page) {
  await page.getByTestId("input-assessor-name").fill("Оценщик Сверка");
  await page.getByTestId("input-participant-name").fill("Первый У. У.");
  await page.locator(".dns-assessor-v2-rail-item", { hasText: "Настройка оценки" }).click({ force: true });
  await page.locator(".dns-assessor-v2-choice-card", { hasText: "Сложный" }).click();
  await page.locator(".dns-assessor-v2-setup-tab", { hasText: "Состав" }).click({ force: true });
  await page.getByTestId("toggle-manual").click();
  await page.locator(".dns-assessor-v2-check-row").first().locator("button").click();
  await page.locator(".dns-assessor-v2-toggle-line", { hasText: "Разбор вместе" }).getByRole("switch").click();
  await page.locator(".dns-assessor-v2-channel-card", { hasText: "Видеосообщения" }).click();
  await page.locator(".dns-assessor-v2-info-card", { hasText: "Уровень 1" }).click();
  await page.locator(".dns-assessor-v2-metric-grid input").nth(1).fill("4100");
  await page.locator(".dns-assessor-v2-metric-grid input").nth(3).fill("4.5");
  await page.locator(".dns-assessor-v2-toggle-line", { hasText: "Тренировочный режим" }).getByRole("switch").click();
  await slide(page.locator(".dns-assessor-v2-slider-row [role=slider]"), 2);
  await page.locator(".dns-assessor-v2-rail-item", { hasText: "Кандидаты" }).click({ force: true });
  await page.getByRole("button", { name: "Копировать настройки" }).click();
  await page.getByTestId("input-participant-name").fill("Второй У. У.");
  await page.getByRole("button", { name: "Пустые поля" }).click();
  await page.getByTestId("input-participant-name").fill("Третий У. У.");
  await page.locator(".dns-assessor-v2-rail-item", { hasText: "Настройка оценки" }).click({ force: true });
  await page.locator(".dns-assessor-v2-choice-card", { hasText: "Лёгкий" }).click();
  await page.getByTestId("button-start").click();
  await page.locator(".dns-assessor-v2-launch-result-row").nth(2).waitFor();
}

async function launchNew(page) {
  await page.getByTestId("input-assessor-name").fill("Оценщик Сверка");
  await page.getByTestId("input-participant-name").fill("Первый У. У.");
  await page.getByTestId("mode-hard").click();
  await page.getByTestId("cab-menu-manual").click();
  await page.getByTestId("toggle-manual").click();
  await page.locator(".cab-manual > section").first().locator(".cab-check input").first().click();
  await page.getByRole("switch", { name: "Видеосообщения" }).click();
  await page.getByTestId("metric-preset").selectOption("calm");
  await page.getByTestId("metric-avgCheck").fill("4100");
  await page.getByTestId("metric-nps").fill("4.5");
  await page.getByRole("switch", { name: "Тренировочный режим" }).click();
  await slide(page.getByRole("slider", { name: "Скорость" }), 2);
  await page.getByRole("button", { name: "Готово" }).click();
  await page.getByRole("switch", { name: "Разбор вместе с оценщиком" }).click();
  await page.getByRole("button", { name: "Скопировать", exact: true }).click();
  await page.getByTestId("input-participant-name").fill("Второй У. У.");
  await page.getByRole("button", { name: "Пустой", exact: true }).click();
  await page.getByTestId("input-participant-name").fill("Третий У. У.");
  await page.getByTestId("mode-easy").click();
  await page.getByTestId("button-start").click();
  await page.getByTestId("last-launch").waitFor();
  await page.getByTestId("last-launch").locator(".cab-tile").nth(2).waitFor();
}

/** Матч ЗРД: у выбора одинаковые подписи групп в обоих видах. */
async function setupMatch(page) {
  await page.getByRole("button", { name: /Покорение|Удержание|./ }).first().waitFor();
  const group = (name) => page.getByRole("group", { name, exact: true });
  await group("Сложность").getByRole("button", { name: "5", exact: true }).click();
  await group("Режим победы").getByRole("button", { name: "Гонка к цели" }).click();
  const second = await page.getByLabel("РРС места 2").locator("option:checked").innerText();
  await group(`Контроллер ${second}`).getByRole("button", { name: "Пусто" }).click();
  const third = await page.getByLabel("РРС места 3").locator("option:checked").innerText();
  await page.getByLabel("РРС места 3").selectOption("chbo2");
  const renamed = await page.getByLabel("РРС места 3").locator("option:checked").innerText();
  assert.notEqual(renamed, third);
  await page.getByLabel(/Выбор игрока/).selectOption("Игрок Матча");
  await group("Режим миссий").getByRole("button", { name: /Вручную/ }).click();
  await page.locator("input[type=checkbox]:not(:checked)").first().check();
  await page.getByRole("button", { name: /^Ключевая миссия:/ }).nth(1).click();
  await page.getByRole("group", { name: "Частота чёрных лебедей" }).getByRole("button", { name: "Шторм" }).click();
  await slide(page.getByRole("slider", { name: "Минут на такт" }), 3);
}

async function zrdOld(page) {
  await page.getByTestId("input-participant-name").fill("Игрок Матча");
  await page.getByRole("button", { name: /^ЗРД/ }).click();
  await page.getByTestId("button-start").click();
  await page.getByRole("dialog").getByRole("button", { name: /Антикризисный год/ }).click();
  await setupMatch(page);
  await page.getByRole("button", { name: "Создать матч" }).click();
  await page.getByText("Коды входа участников").waitFor();
}

async function zrdNew(page) {
  await page.getByTestId("input-participant-name").fill("Игрок Матча");
  await page.getByRole("button", { name: /^ЗРД/ }).click();
  await page.locator("[data-testid^=zrd-scenario-]", { hasText: "Антикризисный год" }).click();
  await setupMatch(page);
  await page.getByTestId("zrd-create").click();
  await page.getByTestId("zrd-match").waitFor();
}

async function samePayload(browser, base) {
  for (const [label, endpoint, oldSteps, newSteps] of [
    ["смена", "/api/live-sessions", launchOld, launchNew],
    ["матч ЗРД", "/api/zrd/match", zrdOld, zrdNew],
  ]) {
    const oldView = await staffPage(browser, base, { width: 1000, height: 800 });
    const oldBodies = collect(oldView.page, endpoint);
    await oldSteps(oldView.page);
    assert.equal(await oldView.page.getByTestId("cab2").count(), 0, "в узком окне должен быть старый вид");
    const newView = await staffPage(browser, base, { width: 1920, height: 950 });
    const newBodies = collect(newView.page, endpoint);
    await newSteps(newView.page);
    assert.ok(oldBodies.length > 0, `${label}: запроса нет`);
    assert.deepEqual(newBodies, oldBodies, `${label}: тело запроса отличается от старого вида`);
    // Одного совпадения мало: оба вида могли бы одинаково потерять настройку.
    if (endpoint === "/api/live-sessions") {
      const content = await (await newView.context.request.get(`${base}/api/simulation-content`)).json();
      const ids = content.cases.map((item) => item.id);
      assert.equal(newBodies.length, 3, "участников три — запросов три");
      const [first, second, third] = newBodies;
      for (const [body, name] of [[first, "Первый У. У."], [second, "Второй У. У."]]) {
        assert.equal(body.participantName, name);
        assert.deepEqual([body.difficulty, body.manualSelection, body.isTestMode, body.speedMultiplier, body.debriefMode], ["hard", true, true, 2, "solo"], name);
        assert.deepEqual([body.initialMetrics.avgCheck, body.initialMetrics.nps, body.enabledChannels.video], [4100, 4.5, false], name);
        assert.deepEqual([...body.selectedCaseIds].sort(), ids.slice(1).sort(), `${name}: снят первый кейс`);
      }
      assert.deepEqual([third.participantName, third.difficulty, third.manualSelection, third.isTestMode, third.speedMultiplier, third.debriefMode, third.enabledChannels.video],
        ["Третий У. У.", "easy", false, false, 1, "joint", false]);
    } else {
      assert.equal(newBodies.length, 1, "матч создаётся одним запросом");
      const [match] = newBodies;
      assert.deepEqual([match.scenario, match.difficulty, match.winMode, match.swanFrequency, match.missionMode, match.seats.map((seat) => seat.controller)],
        ["crisis", 5, "race", "storm", "manual", ["human", "off", "ai", "ai"]]);
    }
    assert.deepEqual([...oldView.errors, ...newView.errors], [], `запуск: ${label}`);
    await oldView.context.close();
    await newView.context.close();
  }
}

/** Сбой на втором участнике: выданные коды не теряются, повтор не создаёт их заново. */
async function partialLaunch(browser, base) {
  const staff = await staffPage(browser, base, { width: 1920, height: 950 });
  const { page, errors, expected } = staff;
  const names = ["Сбой Первый", "Сбой Второй", "Сбой Третий"];
  await page.getByTestId("input-assessor-name").fill("Оценщик Сбой");
  for (const [index, name] of names.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Пустой", exact: true }).click();
    await page.getByTestId("input-participant-name").fill(name);
    await page.getByTestId("mode-easy").click();
  }
  const sent = [];
  let code = "";
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/api/live-sessions", async (route) => {
    sent.push(route.request().postDataJSON().participantName);
    // Второй запрос висит, пока в очередь добавляют участника; третий — повтор, он тоже отказывает.
    if (sent.length === 2) await held;
    if (sent.length === 2 || sent.length === 3) return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    const response = await route.fetch();
    if (sent.length === 1) code = (await response.json()).accessCode;
    return route.fulfill({ response });
  });
  expected.push(["/api/live-sessions", 500]);
  await page.getByTestId("button-start").click();
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Пустой", exact: true }).click();
  await page.getByTestId("input-participant-name").fill("Сбой Добавленный");
  const removers = page.getByRole("button", { name: "Удалить участника" });
  assert.equal(await removers.count(), 4, "кнопки удаления участников");
  for (let index = 0; index < 4; index += 1) assert.ok(await removers.nth(index).isDisabled(), "удаление из очереди закрыто, пока идёт запуск");
  release();
  const alert = page.getByTestId("launch-check").getByRole("alert");
  await alert.waitFor();
  assert.ok(code, "код первого участника не получен");
  assert.match(await alert.innerText(), new RegExp(`Уже созданы: Сбой Первый — ${code}`), "код рядом с ошибкой");
  assert.equal(await page.getByTestId("queue-participant").count(), 3, "созданный участник ушёл из очереди, добавленный во время запуска остался");
  assert.equal(await page.getByTestId("input-participant-name").inputValue(), "Сбой Добавленный", "набранное во время запуска не пропало");
  await shot(page, "ev-launch-partial");
  // Повтор отказал сразу: новых смен нет, а выданный код из сообщения не пропадает.
  await page.getByTestId("button-start").click();
  await page.waitForFunction(() => !document.querySelector("[data-testid=button-start]").disabled);
  assert.match(await alert.innerText(), new RegExp(`Уже созданы: Сбой Первый — ${code}`), "код после повторного сбоя");
  await page.getByTestId("button-start").click();
  await page.getByTestId("last-launch").locator(".cab-tile").nth(2).waitFor();
  assert.deepEqual(sent, [names[0], names[1], names[1], names[1], names[2]], "повтор создаёт только несозданных");
  assert.equal(await page.getByTestId("last-launch").locator(".cab-tile").count(), 3, "в последнем запуске все три кода");
  assert.deepEqual(errors.filter((text) => !/Failed to load resource|Failed to create live sessions/.test(text)), [], "сбой запуска");
  await staff.context.close();
}

/** Сеть пропала на втором участнике: код первого виден сразу, не дожидаясь обновления списка смен. */
async function offlineLaunch(browser, base) {
  const staff = await staffPage(browser, base, { width: 1920, height: 950 });
  const { page, context } = staff;
  await page.getByTestId("input-assessor-name").fill("Оценщик Без Сети");
  for (const [index, name] of ["Сеть Первый", "Сеть Второй"].entries()) {
    if (index > 0) await page.getByRole("button", { name: "Пустой", exact: true }).click();
    await page.getByTestId("input-participant-name").fill(name);
    await page.getByTestId("mode-easy").click();
  }
  let count = 0;
  let code = "";
  await page.route("**/api/live-sessions", async (route) => {
    count += 1;
    if (count === 1) {
      const response = await route.fetch();
      code = (await response.json()).accessCode;
      return route.fulfill({ response });
    }
    await context.setOffline(true);
    return route.abort("internetdisconnected");
  });
  await page.getByTestId("button-start").click();
  const alert = page.getByTestId("launch-check").getByRole("alert");
  await alert.waitFor({ timeout: 8000 });
  assert.ok(code, "код первого участника не получен");
  assert.match(await alert.innerText(), new RegExp(`Уже созданы: Сеть Первый — ${code}`), "код виден без сети");
  await context.setOffline(false);
  await staff.context.close();
}

/** Сеть пропала сразу после создания смен: запуск завершается и коды видны, не дожидаясь списка. */
async function offlineAfterLaunch(browser, base, names) {
  const staff = await staffPage(browser, base, { width: 1920, height: 950 });
  const { page, context } = staff;
  await page.getByTestId("input-assessor-name").fill("Оценщик Обрыв");
  for (const [index, name] of names.entries()) {
    if (index > 0) await page.getByRole("button", { name: "Пустой", exact: true }).click();
    await page.getByTestId("input-participant-name").fill(name);
    await page.getByTestId("mode-easy").click();
  }
  let count = 0;
  await page.route("**/api/live-sessions", async (route) => {
    const response = await route.fetch();
    count += 1;
    if (count === names.length) await context.setOffline(true);
    return route.fulfill({ response });
  });
  await page.getByTestId("button-start").click();
  await page.getByTestId("last-launch").locator(".cab-tile").nth(names.length - 1).waitFor({ timeout: 8000 });
  await context.setOffline(false);
  await staff.context.close();
}

/** Смена, которой нет в памяти сервера (после перезапуска), остаётся в «Результатах» и в счётчике меню. */
async function storedOnly(browser, server) {
  await server.restartWithoutLive();
  const staff = await staffPage(browser, server.base, { width: 1920, height: 950 });
  const { page, errors } = staff;
  await page.getByTestId("cab-menu-results").click();
  const rows = page.getByTestId("staff-results-table").locator("tbody tr");
  await rows.filter({ hasText: "Приёмка К. Б." }).waitFor();
  const saved = (await (await staff.context.request.get(`${server.base}/api/staff/results`)).json()).filter((item) => item.technicalStatus === "completed");
  assert.equal(await rows.count(), saved.length, "строк столько же, сколько сохранённых смен");
  assert.match(await rows.filter({ hasText: "Приёмка К. Б." }).innerText(), /нет данных/);
  assert.match(await page.getByTestId("cab-menu-results").innerText(), new RegExp(`(^|\\D)${saved.length}(\\D|$)`), "счётчик «Результаты»");
  await shot(page, "ev-results-stored");
  await rows.filter({ hasText: "Приёмка К. Б." }).getByRole("button", { name: "Открыть отчёт" }).click();
  await page.waitForURL(/#\/results\//);
  await page.getByRole("tab", { name: "Вывод" }).waitFor();
  assert.match(await page.getByTestId("cab-menu-results").innerText(), new RegExp(`(^|\\D)${saved.length}(\\D|$)`), "счётчик на странице отчёта");
  assert.deepEqual(errors, [], "сохранённые отчёты");
  await staff.context.close();
}

/** Элемент целиком на экране и ничем не перекрыт: прокручивать ничего не нужно. */
async function assertVisible(locator, where) {
  const seen = await locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    return box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight + 0.5 && box.right <= innerWidth + 0.5
      && [box.top + 3, box.bottom - 3].every((y) => node.contains(document.elementFromPoint(box.left + box.width / 2, y)));
  });
  assert.ok(seen, `не видно без прокрутки: ${where}`);
}

const lightness = (color) => {
  const [r, g, b] = color.match(/[\d.]+/g).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

/** Окно порталом берёт ту же тему, что и страница. */
async function assertThemed(dialog, theme, where) {
  await dialog.waitFor();
  const value = lightness(await dialog.evaluate((node) => getComputedStyle(node).backgroundColor));
  assert.ok(theme === "light" ? value > 0.8 : value < 0.25, `фон окна не по теме (${theme}, ${value.toFixed(2)}): ${where}`);
}

/** Схемы справочника читаются: чёрных заливок «по умолчанию» нет, подписи по теме. */
async function assertDiagrams(page, theme, tag) {
  const diagrams = page.locator(".cab-diagram svg").first();
  await diagrams.waitFor();
  const paint = await page.locator(".cab-diagram svg").evaluateAll((nodes) => nodes.flatMap((svg) => ({
    boxes: [...svg.querySelectorAll("rect")].map((node) => getComputedStyle(node).fill),
    texts: [...svg.querySelectorAll("text")].map((node) => getComputedStyle(node).fill),
  })));
  const boxes = paint.flatMap((item) => item.boxes);
  const texts = paint.flatMap((item) => item.texts);
  assert.ok(texts.length > 0, `в схеме нет подписей, ${tag}`);
  assert.ok(!boxes.includes("rgb(0, 0, 0)") && !texts.includes("rgb(0, 0, 0)"), `чёрная заливка в схеме, ${tag}`);
  const weak = texts.filter((color) => { const value = lightness(color); return theme === "light" ? value > 0.65 : value < 0.35; });
  assert.deepEqual(weak, [], `подписи схемы не читаются, ${tag}`);
}

/**
 * Escape в момент появления окна Radix пропускает: слой учитывается после отрисовки.
 * Готовность — фокус внутри окна и ещё два кадра.
 */
async function closeDialog(page) {
  await page.waitForFunction(() => [...document.querySelectorAll("[role=dialog]")].some((node) => node.contains(document.activeElement)));
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
}

async function cabinetScreens(browser, base) {
  const staff = await staffPage(browser, base, { width: 1920, height: 950 });
  const { page, errors, expected } = staff;
  const menu = (id) => page.getByTestId(`cab-menu-${id}`).click();
  const screen = (id) => page.getByTestId(`cab-screen-${id}`).waitFor();
  const resize = async (width, height = 950) => {
    await page.setViewportSize({ width, height });
    await page.getByTestId("cab2").waitFor({ state: width < 1024 ? "detached" : "attached" });
  };
  await screen("new");
  await page.getByTestId("input-assessor-name").fill("Оценщик");
  await page.getByTestId("input-participant-name").fill("Обход Экранов");
  await page.getByTestId("mode-medium").click();

  for (const [width, height] of SIZES) {
    for (const theme of THEMES) {
      await page.setViewportSize({ width, height });
      if ((await page.evaluate(() => localStorage.getItem("dns-simcenter-theme"))) !== theme) await menu("theme");
      const tag = `ev-${width}-${theme}`;
      for (const [item, id] of [["start", "new"], ["manual", "manual"], ["zrd", "zrd"], ["shifts", "shifts"], ["results", "results"]]) {
        await menu(item);
        await screen(id);
        await assertNoSideScroll(page, `${tag} ${id}`);
        const clipped = await page.locator(".cab-tbl-wrap").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length);
        await shot(page, `${tag}-${id}`);
        for (const item of ["roles", "logout"]) await assertVisible(page.getByTestId(`cab-menu-${item}`), `меню ${item}, ${tag} ${id}`);
        if (id === "new") {
          for (const [what, locator] of [["проверка", page.getByTestId("launch-check")], ["запуск", page.getByTestId("button-start")]]) await assertVisible(locator, `${what}, ${tag}`);
          const hidden = await page.locator("[data-testid=launch-check] .cab-check-body").evaluate((node) => node.scrollHeight - node.clientHeight);
          assert.ok(hidden <= 1, `проверка перед запуском не помещается, ${tag}: ${hidden} px`);
        }
        assert.equal(clipped, 0, `таблица обрезана, ${tag} ${id}`);
      }
      await menu("help");
      await page.getByTestId("help-panel").waitFor();
      await assertThemed(page.getByTestId("help-panel"), theme, `справка ${tag}`);
      await shot(page, `${tag}-help`);
      await page.getByTestId("help-panel").getByRole("button", { name: "Вся справка" }).click();
      await page.getByTestId("help-panel").locator("summary").first().click();
      await assertDiagrams(page, theme, tag);
      await shot(page, `${tag}-help-all`);
      await page.getByTestId("help-panel").getByRole("button", { name: "Этот экран" }).click();
      await closeDialog(page);
      await menu("feedback");
      await page.getByTestId("feedback-dialog").waitFor();
      await assertThemed(page.getByTestId("feedback-dialog"), theme, `обратная связь ${tag}`);
      await shot(page, `${tag}-feedback`);
      await closeDialog(page);
      await menu("admin");
      await assertThemed(page.getByRole("dialog"), theme, `пароль администратора ${tag}`);
      await closeDialog(page);
      await menu("shifts");
      await page.getByTestId("shifts-table").getByRole("button", { name: /^Удалить смену/ }).first().click();
      const remove = page.getByTestId("delete-dialog");
      await assertThemed(remove, theme, `удаление ${tag}`);
      assert.notEqual(
        await page.getByTestId("confirm-delete").evaluate((node) => getComputedStyle(node).backgroundImage + getComputedStyle(node).color),
        await page.locator(".cab-btn.cab-primary").first().evaluate((node) => getComputedStyle(node).backgroundImage + getComputedStyle(node).color),
        "кнопка удаления выглядит как главная",
      );
      await shot(page, `${tag}-delete`);
      await remove.getByRole("button", { name: "Отмена" }).click();
      await page.getByTestId("zrd-table").getByRole("button", { name: "Открыть матч" }).first().click();
      const match = page.getByTestId("match-dialog");
      await match.getByRole("button", { name: "Запустить" }).waitFor();
      await assertThemed(match, theme, `матч ${tag}`);
      // Заголовок называет матч и остаётся на месте, когда содержимое прокручено.
      await match.getByRole("button", { name: "Запустить" }).scrollIntoViewIfNeeded();
      const title = match.getByRole("heading", { name: /Матч ЗРД #\d+ · .+ · месяц \d+\/12/ });
      assert.ok(await title.evaluate((node) => { const box = node.getBoundingClientRect(); const at = document.elementFromPoint(box.left + 4, box.top + box.height / 2); return node.contains(at); }), `заголовок матча не виден, ${tag}`);
      await shot(page, `${tag}-match`);
      await closeDialog(page);
    }
  }
  await page.setViewportSize({ width: 1920, height: 950 });

  // Экран, выбранное и набранное переживают узкое окно.
  await menu("start");
  await menu("manual");
  await resize(1000);
  await resize(1920);
  await screen("manual");
  await menu("shifts");
  await page.getByLabel("Найти участника").fill("Первый");
  await page.getByRole("group", { name: "Фильтр смен" }).getByRole("button", { name: /^Ждут входа/ }).click();
  await resize(1000);
  await resize(1920);
  assert.equal(await page.getByLabel("Найти участника").inputValue(), "Первый", "поиск после смены ширины");
  assert.match(await page.locator(".cab-sg button.cab-on").innerText(), /Ждут входа/, "фильтр после смены ширины");
  await menu("feedback");
  await page.getByTestId("feedback-dialog").locator("textarea").fill("Черновик обращения");
  await resize(1000);
  await resize(1920);
  assert.equal(await page.getByTestId("feedback-dialog").locator("textarea").inputValue(), "Черновик обращения", "черновик обращения");
  await page.getByRole("button", { name: "Отмена" }).click();

  // Смены: копия кода, наблюдение, удаление с подтверждением.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const row = page.getByTestId("shifts-table").locator("tbody tr").first();
  await row.getByRole("button", { name: /^Скопировать код/ }).click();
  const code = (await row.getByRole("button", { name: /^Скопировать код/ }).innerText()).trim();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), code, "код в буфере");
  const before = await page.getByTestId("shifts-table").locator("tbody tr").count();
  await row.getByRole("button", { name: /^Удалить смену/ }).click();
  await page.getByTestId("delete-dialog").getByRole("button", { name: "Отмена" }).click();
  assert.equal(await page.getByTestId("shifts-table").locator("tbody tr").count(), before, "отмена не удаляет");
  await row.getByRole("button", { name: /^Удалить смену/ }).click();
  await shot(page, "ev-delete");
  await page.getByTestId("confirm-delete").click();
  await page.waitForFunction((count) => document.querySelectorAll("[data-testid=shifts-table] tbody tr").length === count, before - 1);
  await page.getByLabel("Найти участника").fill("");
  await page.getByRole("group", { name: "Фильтр смен" }).getByRole("button", { name: /^Все/ }).click();
  await page.getByTestId("shifts-table").getByRole("button", { name: "Наблюдать" }).first().click();
  await page.waitForURL(/#\/simulation/);
  // Страница смены открывается целиком, кабинет размонтируется: очередь должна это пережить.
  await page.getByTestId("cab2").waitFor({ state: "detached" });
  await page.goto(`${base}/#/evaluator`);
  await page.getByTestId("cab2").waitFor();

  // Матч: окно, подключение игрока, лебедь, пауза.
  await menu("shifts");
  await page.getByTestId("zrd-table").getByRole("button", { name: "Открыть матч" }).first().click();
  const match = page.getByTestId("match-dialog");
  await match.getByRole("button", { name: "Запустить" }).waitFor();
  assert.match(await match.innerText(), /сейчас ИИ · уровень \d/, "уровень ИИ у свободного места");
  assert.match(await match.innerText(), /Игрок начнёт со следующего месяца/);
  const picker = match.getByLabel(/^Выбор игрока для /).first();
  await picker.selectOption("Обход Экранов");
  const humans = await match.getByRole("button", { name: "Код", exact: true }).count();
  await picker.locator("xpath=..").getByRole("button", { name: "Подключить" }).click();
  await match.getByRole("status").filter({ hasText: "Игрок Обход Экранов подключён" }).waitFor();
  await match.getByRole("button", { name: "Код", exact: true }).nth(humans).waitFor();
  const seatRow = match.locator(".cab-line", { hasText: "Обход Экранов" }).filter({ has: page.getByRole("button", { name: "Ссылка" }) });
  const seatCode = (await seatRow.locator("b.cab-n").innerText()).trim();
  await seatRow.getByRole("button", { name: "Код", exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), seatCode, "код места в буфере");
  await seatRow.getByRole("button", { name: "Ссылка" }).click();
  assert.ok((await page.evaluate(() => navigator.clipboard.readText())).includes(seatCode), "ссылка входа в буфере");
  await shot(page, "ev-match-attach");
  await match.getByRole("button", { name: "Запустить" }).click();
  await match.getByRole("status").filter({ hasText: "Лебедь запущен" }).waitFor();
  await match.getByRole("button", { name: "Пауза" }).click();
  await match.getByRole("button", { name: "Возобновить" }).waitFor();
  await shot(page, "ev-match");
  await page.keyboard.press("Escape");

  // Результаты: сохранённые отчёты из базы без повторов, отчёт с тем же меню.
  await menu("results");
  const rows = page.getByTestId("staff-results-table").locator("tbody tr");
  await rows.first().waitFor();
  const stored = await (await page.context().request.get(`${base}/api/staff/results`)).json();
  assert.equal(await rows.count(), stored.filter((item) => item.technicalStatus === "completed").length, "строк результатов столько же, сколько завершённых смен");
  assert.match(await page.getByTestId("cab-menu-results").innerText(), new RegExp(`(^|\\D)${await rows.count()}(\\D|$)`), "счётчик «Результаты» равен таблице");
  await rows.first().getByRole("button", { name: "Открыть отчёт" }).click();
  await page.waitForURL(/#\/results\//);
  await page.getByRole("tab", { name: "Вывод" }).waitFor();
  for (const id of ["start", "shifts", "results", "help", "feedback", "theme", "admin", "roles", "logout"]) {
    assert.equal(await page.getByTestId(`cab-menu-${id}`).count(), 1, `в меню на итогах нет пункта ${id}`);
  }
  await shot(page, "ev-report-menu");
  await menu("help");
  await page.getByTestId("help-panel").getByRole("button", { name: "Что нового" }).click();
  await page.getByTestId("help-panel").locator("summary").first().click();
  await shot(page, "ev-help-news");
  await page.getByTestId("help-panel").getByRole("button", { name: "Вся справка" }).click();
  await page.getByTestId("help-panel").locator("summary").first().click();
  await shot(page, "ev-help-all");
  await page.keyboard.press("Escape");
  await menu("shifts");
  await page.waitForURL(/#\/evaluator/);
  await screen("shifts");

  // В администратора: пароль спрашивается, неверный не пускает.
  await menu("admin");
  expected.push(["/api/staff/elevate", 401], ["/api/staff/elevate", 403]);
  await page.getByTestId("admin-access-password").fill("неверный-пароль");
  await page.getByTestId("confirm-admin-access").click();
  await page.getByRole("dialog").getByRole("alert").waitFor();
  await shot(page, "ev-admin-access");
  await page.getByRole("button", { name: "Отмена" }).click();
  await menu("roles");
  await page.getByTestId("role-participant").waitFor();
  await page.goto(`${base}/#/evaluator`);
  // Участник, по которому смена уже создана, не возвращается в очередь после «Наблюдать».
  await menu("start");
  await screen("new");
  await page.getByTestId("input-assessor-name").fill("Оценщик");
  await page.getByTestId("input-participant-name").fill("Запущенный З. З.");
  await page.getByTestId("mode-easy").click();
  await page.getByRole("button", { name: "Пустой", exact: true }).click();
  await page.getByTestId("input-participant-name").fill("Ждущий Ж. Ж.");
  await page.getByTestId("button-start").click();
  await page.getByTestId("last-launch").waitFor();
  await menu("shifts");
  await page.getByTestId("shifts-table").getByRole("button", { name: "Наблюдать" }).first().click();
  await page.waitForURL(/#\/simulation/);
  await page.getByTestId("cab2").waitFor({ state: "detached" });
  await page.goto(`${base}/#/evaluator`);
  await page.getByTestId("cab2").waitFor();
  await menu("start");
  await screen("new");
  assert.equal(await page.getByTestId("input-participant-name").inputValue(), "Ждущий Ж. Ж.", "незапущенный остался в очереди");
  assert.equal(await page.getByTestId("cab2").getByText("Запущенный З. З.").count(), 0, "запущенный участник вернулся в очередь");
  await menu("logout");
  await page.waitForURL(/#\/staff-login/);
  // После выхода ФИО из очереди не остаются следующему, кто войдёт в этой вкладке.
  await page.getByTestId("staff-login-username").fill("evaluator");
  await page.getByTestId("staff-login-password").fill(password);
  await page.getByTestId("staff-login-submit").click();
  await page.getByTestId("cab2").waitFor();
  await menu("start");
  await screen("new");
  assert.equal(await page.getByTestId("input-participant-name").inputValue(), "", "ФИО из очереди пережило выход");
  assert.deepEqual(errors.filter((text) => !/Failed to load resource|elevat/i.test(text)), [], "кабинет оценщика");
  await staff.context.close();

  // Верный пароль администратора открывает кабинет администратора.
  const elevated = await staffPage(browser, base, { width: 1920, height: 950 });
  await elevated.page.getByTestId("cab-menu-admin").click();
  await elevated.page.getByTestId("admin-access-password").fill(adminPassword);
  await elevated.page.getByTestId("confirm-admin-access").click();
  await elevated.page.waitForURL(/#\/admin/);
  await elevated.context.close();
}

async function results(browser, base) {
  const player = await playShift(browser, base, "Приёмка К. Б.");
  const { page, errors, expected, staffState, csrfToken, context } = player;
  // Участник: итог из состояния смены.
  assert.equal(await page.getByTestId("cab-menu-toggle").count(), 0, "участнику показано меню кабинета");
  await page.getByRole("tab", { name: "Вывод" }).click();
  await walkResults(page, "participant");
  await page.getByRole("tab", { name: "Вывод" }).click();
  await compareViews(page, "участник", false);
  await exportErrors(page, expected);
  assert.deepEqual(errors, [], "итоги участника");
  // Перезапуск: live-сессию участник закрыть не может (маршрут только для служебных), это старое поведение.
  expected.push(["/api/live-sessions/", 401]);
  await page.getByTestId("button-restart").click();
  await page.getByTestId("role-participant").waitFor();
  await context.close();

  const staff = await openPage(browser, { width: 1920, height: 950 }, "dark", staffState);
  const view = staff.page;
  // Вход выполнен запросом, поэтому токен, который обычно кладёт форма входа, ставится здесь.
  await staff.context.addInitScript((token) => localStorage.setItem("dns-simcenter.csrfToken", token), csrfToken);
  await view.goto(`${base}/#/`);
  const rows = await (await staff.context.request.get(`${base}/api/staff/results`)).json();
  const saved = rows.find((item) => item.participantName === "Приёмка К. Б.");
  assert.ok(saved, "смена не сохранена");
  await view.goto(`${base}/#/results/${saved.id}`);
  await view.getByTestId("results-preview").waitFor();
  await shot(view, "res-staff-first");
  await walkResults(view, "staff");
  await view.getByRole("tab", { name: "Магазин и сроки" }).click();
  await view.getByTestId("results-call-log").waitFor();
  // Смену запустили без своих показателей: колонки «В начале» нет, а таблица сроков помещается целиком.
  assert.ok(!(await view.getByTestId("results-metrics").innerText()).includes("В начале"), "колонка без данных");
  await view.setViewportSize({ width: 1366, height: 650 });
  const clipped = await view.locator(".cab-tbl-wrap").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).length);
  assert.equal(clipped, 0, "таблица обрезана по ширине");
  await view.setViewportSize({ width: 1920, height: 950 });
  assert.match(await view.getByTestId("results-call-log").innerText(), /На балл не влияет/);
  await view.getByRole("button", { name: "Написать участнику" }).click();
  await view.getByRole("dialog").waitFor();
  assert.equal(await view.locator("[data-testid=mail-dialog] input[type=email]").inputValue(), "probe@example.com");
  await shot(view, "res-staff-mail");
  await view.getByRole("button", { name: "Письмо", exact: true }).click();
  await view.getByRole("button", { name: "Назначить обучение" }).click();
  await view.getByRole("button", { name: "Close" }).click();
  await view.getByTestId("cab-menu-toggle").click();
  await view.getByTestId("cab-menu-shifts").hover();
  await view.locator(".cab-tip").waitFor();
  await shot(view, "res-staff-collapsed-tip");
  await view.getByTestId("cab-menu-toggle").click();
  await keepsStateOnResize(view);
  await compareViews(view, "оценщик", true);
  await view.getByTestId("button-restart").click();
  await view.waitForURL(/#\/evaluator/);
  assert.deepEqual(staff.errors, [], "итоги оценщика");
  staff.expected.push(["/api/staff/results/999999", 404]);
  await view.goto(`${base}/#/results/999999`);
  await view.getByText("Не удалось загрузить результат").waitFor();
  await shot(view, "res-staff-error");
  // Ответ контента после выхода задержан: прежний вход не должен мелькать, пока он идёт.
  let release = () => {};
  const held = new Promise((resolve) => { release = resolve; });
  await view.route("**/api/simulation-content", async (route) => { await held; await route.continue(); });
  await view.getByTestId("cab-menu-logout").click();
  await view.waitForURL(/#\/staff-login/);
  await view.getByTestId("staff-login-username").waitFor();
  assert.equal(await view.locator(".dns-ios-login").count(), 0, "после выхода мелькает прежний вход");
  release();
  assert.deepEqual(staff.errors, [], "ошибка загрузки и выход");
  await staff.context.close();
  return saved.id;
}

const browser = await chromium.launch({ executablePath, headless: true });
try {
  for (const scene of ["on", "off"]) {
    const server = await startServer(scene);
    try {
      if (!process.env.ONLY || process.env.ONLY === "join") {
        await joinScreens(browser, server.base, scene);
        if (scene === "on") await oneWindowScreens(browser, server.base);
        console.log(`Вход при STORE_SCENE=${scene}: проверен.`);
      }
      if (scene === "on" && process.env.ONLY !== "join") {
        await lostDecision(browser, server.base);
        console.log("Обрыв ответа на последнее решение: проверен.");
        await results(browser, server.base);
        console.log("Итоги участника и оценщика: проверены.");
        await storedOnly(browser, server);
        console.log("Смена только в базе: проверена.");
        await partialLaunch(browser, server.base);
        console.log("Сбой запуска на втором участнике: проверен.");
        await offlineLaunch(browser, server.base);
        console.log("Обрыв сети на втором участнике: проверен.");
        await offlineAfterLaunch(browser, server.base, ["Один Без Сети"]);
        await offlineAfterLaunch(browser, server.base, ["Очередь Первый", "Очередь Второй"]);
        console.log("Обрыв сети сразу после запуска: проверен.");
        await samePayload(browser, server.base);
        console.log("Запуск смены и матча: тело запроса совпадает со старым видом.");
        await cabinetScreens(browser, server.base);
        console.log("Кабинет оценщика: проверен.");
      }
    } finally {
      server.stop();
    }
  }
} finally {
  await browser.close();
}
