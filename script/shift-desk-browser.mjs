// Приёмка вида «два монитора» в браузере: production-сборка с боевым CSP, STORE_SCENE=on и off.
// Нужны `npm run build` и Chromium: свой Playwright или CHROME / PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.
// SHOTS=<папка> сохраняет снимки; SIZE=1366x650 и THEME=light задают окно и тему.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";

const [width, height] = (process.env.SIZE || "1920x950").split("x").map(Number);
const theme = process.env.THEME || "dark";
const shots = process.env.SHOTS || "";
const password = "DeskAcceptanceEvaluator!123";
const executablePath = process.env.CHROME || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined;
// Вход по коду сначала пробует матч ЗРД (lib/join-by-code.ts): для кода живой сессии 404 там ожидаем.
const EXPECTED_404 = "/api/zrd/match/join";
const HALL_FILES = /people-[\w-]+\.bin|\/scene-[\w-]+\.js|hall0?-[\w-]+\.(mp3|jpg)/;
// Модуль зала узнаётся по содержимому: имя чанка сборщик меняет.
const isHallModule = (body) => body.includes("store-hall");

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
  const dir = mkdtempSync(path.join(os.tmpdir(), "dns-desk-"));
  const env = {
    ...process.env,
    SQLITE_PATH: path.join(dir, "desk.db"),
    SESSION_SECRET: "desk-acceptance-session-secret-00000000000",
    ADMIN_PASSWORD: "DeskAcceptanceAdmin!123",
    EVALUATOR_PASSWORD: password,
    HOST: "127.0.0.1",
    PORT: String(await freePort()),
    STORE_SCENE: storeScene,
  };
  const base = `http://127.0.0.1:${env.PORT}`;
  const boot = async () => {
    const logs = [];
    const child = spawn(process.execPath, ["dist/index.cjs"], { env: { ...env, NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"] });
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

async function staffSession(browser, base) {
  const context = await browser.newContext();
  const login = await context.request.post(`${base}/api/staff/login`, { data: { role: "evaluator", username: "evaluator", password } });
  assert.ok(login.ok(), `вход оценщика: ${login.status()}`);
  const { csrfToken } = await login.json();
  return {
    context,
    async create(participantName, extra = {}) {
      const response = await context.request.post(`${base}/api/live-sessions`, {
        headers: { Origin: base, "X-CSRF-Token": csrfToken },
        data: {
          assessorName: "Оценщик", participantName, manualSelection: true, timeLimit: 30, speedMultiplier: 5,
          selectedCaseIds: ["CASE-03", "CASE-07", "CASE-02", "CASE-06", "CASE-01"],
          enabledChannels: { audio: true, email: true, messenger: true, video: true },
          ...extra,
        },
      });
      assert.ok(response.ok(), `сессия: ${response.status()} ${await response.text()}`);
      return response.json();
    },
    results: async () => (await context.request.get(`${base}/api/staff/results`)).json(),
    details: async (sessionId) => (await context.request.get(`${base}/api/staff/results/${sessionId}`)).json(),
  };
}

/** Страница участника: копит ошибки консоли, нарушения CSP, ответы 4xx/5xx и список запросов. */
async function participant(browser, base, code, size = { width, height }, prepare) {
  const context = await browser.newContext({ viewport: size });
  await context.addInitScript((value) => {
    localStorage.setItem("dns-simcenter-theme", value);
    document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
  }, theme);
  await prepare?.(context);
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.location().url.endsWith(EXPECTED_404)) errors.push(`console: ${message.text()} ${message.location().url}`);
  });
  page.on("response", (response) => { if (response.status() >= 400 && !response.url().endsWith(EXPECTED_404)) errors.push(`${response.status()} ${response.url()}`); });
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(`${base}/#/student`);
  await page.getByTestId("student-live-access-code").fill(code);
  await page.getByTestId("student-join-live-session").click();
  return { context, page, errors, requests };
}

/**
 * Дождаться очередной отправки состояния участника целиком и сразу перезагружать: следующая ещё не ушла.
 * Иначе reload обрывает запрос на лету, и в консоли остаётся «Failed to fetch».
 */
async function studentSyncDone(page) {
  const response = await page.waitForResponse((item) => item.url().endsWith("/student-sync"));
  await response.finished();
}

const shot = async (page, name) => {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}-${width}-${theme}.png`) });
};

async function front(page, n) {
  if ((await page.getByTestId(`desk-front-${n}`).getAttribute("aria-pressed")) !== "true") {
    await page.getByTestId(`desk-front-${n}`).click();
    await page.waitForTimeout(800);
  }
}

/** Стол не прокручивается ни кодом, ни клавишей Tab: иначе шапка уезжает за экран. */
async function assertNoHiddenScroll(page) {
  const force = () => page.evaluate(() => [...document.querySelectorAll(".sd, .sd .sd-screen")].map((node) => {
    node.scrollTop = 500;
    node.scrollLeft = 500;
    return node.scrollTop + node.scrollLeft;
  }));
  assert.ok((await force()).every((value) => value === 0), "стол прокручивается");
  for (let i = 0; i < 25; i += 1) await page.keyboard.press("Tab");
  assert.ok((await force()).every((value) => value === 0), "стол прокрутился от Tab");
}

async function playShift(browser, base, staff) {
  // Смена с запасом: на медленном раннере все шаги должны успеть случиться.
  const config = await staff.create("Приёмка С. Т.", { timeLimit: 40 });
  const { context, page, errors, requests } = await participant(browser, base, config.accessCode);
  const id = (name) => page.getByTestId(name);
  await id("desk-start").waitFor({ timeout: 60_000 });
  await shot(page, "01-loading");
  await page.waitForFunction(() => !document.querySelector("[data-testid=desk-start]")?.disabled, null, { timeout: 60_000 });
  await shot(page, "02-start");
  await id("desk-start").click();
  await page.waitForTimeout(1200);
  await shot(page, "03-common");
  await assertHeaderFits(page);

  const need = new Set(["missed", "reloadCall", "answered", "mark", "personal", "mail", "chat", "video", "decision", "pause", "reload"]);
  const done = (step) => {
    if (need.delete(step)) console.log(`  ${step}`);
  };
  const decide = async (name) => {
    if (!(await id("option-0").isVisible()) || !(await id("option-0").isEnabled())) return;
    await id("option-0").click();
    await shot(page, `${name}-picked`);
    await id("desk-send").click();
    await id("desk-sent").waitFor();
    await page.waitForTimeout(300);
    await shot(page, `${name}-sent`);
    done("decision");
    await id("desk-next").click();
  };

  const deadline = Date.now() + 420_000;
  while (need.size && Date.now() < deadline) {
    await page.waitForTimeout(300);
    assert.equal(await id("desk-results").count(), 0, `смена кончилась раньше проверок: ${[...need]}`);

    if (await id("desk-call").isVisible()) {
      if (need.has("missed")) {
        await shot(page, "04-call");
        // Перезагрузка во время звонка. На паузе срок звонка стоит, поэтому результат не зависит от скорости машины.
        // Перезагрузка идущего звонка без паузы здесь не проверяется: она закрыта только call-controller-check.
        await id("desk-dock-pause").click();
        await id("desk-resume").waitFor();
        await studentSyncDone(page);
        await page.reload();
        await id("desk-resume").waitFor({ timeout: 60_000 });
        await id("desk-call").waitFor();
        assert.equal(await id("desk-start").count(), 0, "после перезагрузки снова стартовое окно");
        await shot(page, "04-call-reload");
        await id("desk-resume").click();
        done("reloadCall");
        await id("desk-call").waitFor({ state: "detached", timeout: 20_000 });
        done("missed");
        await front(page, 2);
        await page.locator(".sd-task", { hasText: "Пропущенный" }).first().click();
        await id("desk-call-banner").waitFor();
        // Пропущенное видео показывает кадр, но само не играет.
        const clip = page.locator(".sd-video video");
        if (await clip.count()) {
          await page.waitForFunction(() => {
            const video = document.querySelector(".sd-video video");
            return video && video.readyState >= 2 && !video.seeking && video.currentTime > 0;
          });
          assert.ok(await clip.evaluate((video) => video.paused), "пропущенное видео запустилось само");
          done("video");
          await page.waitForTimeout(300);
        }
        await shot(page, "05-missed");
        // Пока задача главного сценария ждёт решения, следующая (и посетитель) не приходит.
        await decide("05-missed");
      } else {
        // Звонок длится 10 настоящих секунд: на медленной машине не успели — примем следующий.
        if (!(await id("call-answer").click({ timeout: 8000 }).then(() => true, () => false))) continue;
        await page.waitForTimeout(900);
        done("answered");
        // Принятый видеозвонок тоже показывает ролик: отдельной задачи с кнопкой может уже не быть.
        if (await page.locator(".sd-video video").count()) done("video");
        await shot(page, "06-answered");
        await decide("06-answered");
      }
      continue;
    }

    // Личное обращение обязано случиться: проверяем карточку и отвечаем в ней.
    const card = page.locator(".store-hall .who[role=alertdialog]");
    if (need.has("personal") && (await card.count())) {
      await front(page, 1);
      if (await card.count()) {
        const heights = await card.locator(".op").evaluateAll((nodes) => nodes.map((node) => node.offsetHeight));
        assert.ok(new Set(heights).size === 1 && heights[0] < 70, `ответы карточки разной высоты или в две строки: ${heights}`);
        await shot(page, "18-personal");
        // Карточка живёт 15 секунд: не успели — дождёмся следующей.
        if (await card.locator(".op").first().click({ timeout: 3000 }).then(() => true, () => false)) {
          await card.waitFor({ state: "detached" });
          done("personal");
        }
      }
      continue;
    }

    const listen = page.locator(".store-hall [data-act=listen]");
    // Ждущий в зале задерживает личные обращения: принимаем. Сам приход проверяет visitorFlow.
    if (await listen.count()) {
      await front(page, 1);
      await listen.first().click();
      await decide("08-visitor-next");
      continue;
    }

    const mark = page.locator(".store-hall .tg.hot[aria-label*='Пиковая']");
    if (need.has("mark") && (await mark.count())) {
      await front(page, 1);
      await page.waitForTimeout(600);
      await shot(page, "09-mark-hall");
      const cap = await id("desk-cap-2").getAttribute("title");
      assert.ok(!cap.includes("Пиковая"), `дашборд повторяет метку зала: ${cap}`);
      await mark.first().click();
      await id("option-0").waitFor();
      await page.waitForTimeout(900);
      await shot(page, "10-mark-dash");
      assert.equal(await page.locator(".store-hall .tg.hot[aria-label*='Пиковая']").count(), 0, "метка осталась после открытия задачи");
      done("mark");
      await decide("10-mark");
      continue;
    }

    await front(page, 2);
    for (const kind of ["mail", "chat", "video"]) {
      const task = id(`desk-task-${kind}`).first();
      if (!need.has(kind) || !(await task.isVisible())) continue;
      await task.click();
      if (kind === "video" && !(await id("video-play").isVisible())) continue;
      await page.waitForTimeout(700);
      await task.hover().catch(() => undefined);
      await page.waitForTimeout(300);
      await shot(page, `11-${kind}-tip`);
      await page.mouse.move(width / 2, height - 5);
      if (kind === "video") {
        await id("video-play").click();
        await page.waitForTimeout(1500);
      }
      await shot(page, `11-${kind}`);
      done(kind);
      await decide(`11-${kind}`);
      break;
    }

    if (need.has("pause") && !need.has("decision") && !(await id("desk-call").isVisible())) {
      await id("button-pause").hover();
      await page.waitForTimeout(300);
      await shot(page, "12-pause-tip");
      await id("button-pause").click();
      await id("desk-resume").waitFor();
      await shot(page, "13-pause");
      await id("desk-resume").click();
      await assertNoHiddenScroll(page);
      await front(page, 0);
      await shot(page, "14-common-busy");
      await front(page, 2);
      done("pause");
    }

    if (need.has("reload") && !need.has("missed") && !need.has("decision") && !(await id("desk-call").isVisible())) {
      await studentSyncDone(page);
      if (await id("desk-call").isVisible()) continue;
      const waiting = await page.locator(".store-hall [data-act=listen]").count();
      await page.reload();
      await id("desk-dashboard").waitFor({ timeout: 30_000 });
      await page.locator(".store-hall").waitFor({ timeout: 30_000 });
      assert.equal(await id("desk-start").count(), 0, "после перезагрузки снова стартовое окно");
      if (waiting) await page.locator(".store-hall [data-act=listen]").waitFor({ timeout: 20_000 });
      await shot(page, "15-reload");
      done("reload");
    }
  }
  assert.equal(need.size, 0, `за смену не случилось: ${[...need]}`);

  // Оценщик: тот же стол и зал только для просмотра, без звонка и личных обращений.
  const watch = await staff.context.newPage();
  await watch.setViewportSize({ width, height });
  await watch.addInitScript(([value, look]) => {
    localStorage.setItem("dns-simcenter-theme", look);
    for (const store of [localStorage, sessionStorage]) {
      store.setItem("rrs.live.config", value);
      store.setItem("rrs.live.role", "assessor-monitor");
    }
  }, [JSON.stringify(config), theme]);
  const watched = [];
  watch.on("pageerror", (error) => watched.push(error.message));
  await watch.goto(`${base}/#/simulation`);
  await watch.getByTestId("shift-desk").waitFor({ timeout: 30_000 });
  await watch.locator(".store-hall").waitFor({ timeout: 30_000 });
  await watch.waitForTimeout(5000);
  await shot(watch, "19-assessor");
  await assertHeaderFits(watch);
  assert.equal(await watch.getByTestId("desk-call").count(), 0, "оценщику показан звонок");
  assert.equal(await watch.locator(".store-hall .who[role=alertdialog]").count(), 0, "оценщику показано личное обращение");
  assert.deepEqual(watched, [], watched.join("\n"));
  await watch.close();

  await front(page, 2);
  if (await id("desk-call").isVisible()) await id("call-message-0").click();
  await id("button-end").click();
  await shot(page, "16-finish");
  await id("desk-finish-confirm").click();
  await id("desk-results").waitFor();
  await page.waitForFunction(() => !document.querySelector("[data-testid=desk-results]")?.disabled);
  await shot(page, "17-end");
  // Итог целиком в окне: заголовок и кнопка не уезжают за край.
  const inside = await page.evaluate(() => [".sd-summary h1", ".sd-summary [data-testid=desk-results]"].map((selector) => {
    const box = document.querySelector(selector).getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  }));
  assert.deepEqual(inside, [true, true], "итог смены выше окна");
  assert.ok(requests.some((url) => url.includes("people-")), "зал не грузил людей");
  assert.deepEqual(errors, [], errors.join("\n"));
  // Кнопку не нажимаем: результат уже должен лежать на сервере.
  await page.waitForTimeout(3000);
  await context.close();
  const saved = (await staff.results()).find((item) => item.participantName === "Приёмка С. Т.");
  assert.equal(saved?.technicalStatus, "completed", "смена не сохранена завершённой");
  const details = await staff.details(saved.id);
  assert.ok(details.result, "результат не сохранён без нажатия кнопки");
  assert.ok(details.answers.length > 0, "решения не сохранены");

  // Оставленное окно итога само открывает результаты.
  const second = await staff.create("Приёмка А. В.");
  const idle = await participant(browser, base, second.accessCode);
  await idle.page.getByTestId("desk-start").click({ timeout: 60_000 });
  await front(idle.page, 2);
  await idle.page.getByTestId("button-end").click();
  await idle.page.getByTestId("desk-finish-confirm").click();
  await idle.page.getByTestId("desk-results").waitFor();
  await idle.page.waitForURL(/#\/results/, { timeout: 90_000 });
  assert.deepEqual(idle.errors, [], idle.errors.join("\n"));
  await idle.context.close();
}

const tabTo = async (page, testId) => {
  for (let i = 0; i < 30; i += 1) {
    if ((await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))) === testId) return;
    await page.keyboard.press("Tab");
  }
  assert.fail(`с клавиатуры не дойти до ${testId}`);
};

async function join(browser, base, staff, name, extra, prepare) {
  const config = await staff.create(name, extra);
  return participant(browser, base, config.accessCode, { width, height }, prepare);
}

const start = async (page) => {
  await page.waitForFunction(() => document.querySelector("[data-testid=desk-start]")?.disabled === false, null, { timeout: 60_000 });
  await page.getByTestId("desk-start").click();
};

/** Довести смену до выбранного варианта: открыть задачу, звонки отклонять. */
async function openDecision(page) {
  const id = (name) => page.getByTestId(name);
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await id("desk-call").isVisible()) await id("call-message-0").click();
    await front(page, 2);
    if ((await id("option-0").isVisible()) && (await id("option-0").isEnabled())) return;
    const task = page.locator(".sd-task").first();
    if (await task.isVisible()) await task.click();
    await page.waitForTimeout(500);
  }
  assert.fail("не дождались задачи с вариантами");
}

/** 403 на отправке решения: кнопка «Продолжить здесь» доступна поверх итога и после перезагрузки. */
async function lostAccess(browser, base, staff) {
  const name = "Приёмка Б. С.";
  const { context, page, errors } = await join(browser, base, staff, name);
  const id = (testId) => page.getByTestId(testId);
  const deny = (route) => route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ message: "Нет доступа" }) });
  await start(page);
  await openDecision(page);
  await page.route("**/api/sessions/*/decide", deny);
  await id("option-0").click();
  await id("desk-send").click();
  await id("link-problem-action").waitFor();
  await id("button-end").click();
  await id("desk-finish-confirm").click();
  await id("desk-results").waitFor();
  await tabTo(page, "link-problem-action");
  await shot(page, "20-403-end");

  await studentSyncDone(page);
  await page.reload();
  await id("link-problem-action").waitFor({ timeout: 60_000 });
  await shot(page, "21-403-reload");
  await page.unroute("**/api/sessions/*/decide", deny);
  await tabTo(page, "link-problem-action");
  await page.keyboard.press("Enter");
  await id("link-problem").waitFor({ state: "detached", timeout: 30_000 });
  await assert.doesNotReject(async () => {
    for (const until = Date.now() + 30_000; ; await page.waitForTimeout(500)) {
      const saved = (await staff.results()).find((item) => item.participantName === name);
      if (saved?.technicalStatus === "completed") {
        const details = await staff.details(saved.id);
        if (details.result && details.answers.length > 0) return;
      }
      if (Date.now() > until) throw new Error(`результат не сохранён: ${JSON.stringify(saved)}`);
    }
  });
  assert.deepEqual(errors.filter((text) => !/403|Failed to send decision/.test(text)), [], errors.join("\n"));
  await context.close();
}

/** Посетитель ждёт в зале: сигнал один раз, дашборд его не повторяет, «Выслушать» открывает задачу. */
async function visitorFlow(browser, base, staff) {
  const { context, page, errors } = await join(browser, base, staff, "Приёмка П. С.", { selectedCaseIds: ["CASE-07"] });
  const id = (testId) => page.getByTestId(testId);
  await start(page);
  await front(page, 1);
  const listen = page.locator(".store-hall [data-act=listen]");
  await listen.waitFor({ timeout: 120_000 });
  const name = await page.locator(".store-hall .who b").first().innerText();
  await page.waitForFunction(() => sessionStorage.getItem("dns-desk-heard")?.includes("CASE-07"), null, { timeout: 30_000 });
  await shot(page, "07-visitor-hall");
  const cap = await id("desk-cap-2").getAttribute("title");
  assert.ok(!cap.includes(name), `дашборд повторяет сигнал о посетителе: ${cap}`);
  // Перезагрузка: человек всё ещё ждёт, сигнал о нём не повторяется.
  await studentSyncDone(page);
  const heard = await page.evaluate(() => sessionStorage.getItem("dns-desk-heard"));
  await page.reload();
  await front(page, 1);
  await listen.waitFor({ timeout: 60_000 });
  assert.equal(await page.evaluate(() => sessionStorage.getItem("dns-desk-heard")), heard);
  await listen.click();
  await id("option-0").waitFor();
  await shot(page, "08-visitor-dash");
  await id("option-0").click();
  await id("desk-send").click();
  await id("desk-sent").waitFor();
  assert.deepEqual(errors, [], errors.join("\n"));
  await context.close();
}

/** Звонок поверх «Завершить смену?»: фокус с клавиатуры доходит до «Ответить», окно его не забирает. */
async function callOverDialog(browser, base, staff) {
  const { context, page, errors } = await join(browser, base, staff, "Приёмка З. В.", { selectedCaseIds: ["CASE-03"] });
  const id = (testId) => page.getByTestId(testId);
  await start(page);
  await front(page, 2);
  await id("button-end").click();
  await id("desk-finish-confirm").waitFor();
  await id("desk-call").waitFor({ timeout: 120_000 });
  await tabTo(page, "call-answer");
  await page.waitForTimeout(2000);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-testid")), "call-answer", "окно забрало фокус у «Ответить»");
  await shot(page, "26-call-over-dialog");
  await page.keyboard.press("Enter");
  await id("desk-call").waitFor({ state: "detached" });
  await page.waitForFunction(() => sessionStorage.getItem("rrs.runtime-draft")?.includes('"outcome":"answered"'));
  assert.deepEqual(errors, [], errors.join("\n"));
  await context.close();
}

/** Модуль зала не загрузился: задачи зала на дашборде, есть «Повторить»; заодно лимит пауз и окна. */
async function brokenHall(browser, base, staff) {
  const block = async (route) => {
    const response = await route.fetch();
    return isHallModule(await response.text()) ? route.abort() : route.fulfill({ response });
  };
  const { context, page } = await join(browser, base, staff, "Приёмка В. З.", { selectedCaseIds: ["CASE-07"] },
    (ctx) => ctx.route("**/assets/*.js", block));
  const id = (testId) => page.getByTestId(testId);
  await start(page);
  await front(page, 1);
  await id("desk-hall-failed").waitFor({ timeout: 30_000 });
  assert.ok((await id("desk-hall-failed").innerText()).includes("Зал не загрузился, задачи приходят на дашборд"));
  await shot(page, "22-hall-failed");
  // Посетитель приходит задачей дашборда: звучит сигнал, у монитора тень и подпись.
  await page.waitForFunction(() => sessionStorage.getItem("dns-desk-heard")?.includes("CASE-07"), null, { timeout: 90_000 });
  await page.locator("[data-testid=desk-monitor-2].sd-hot").waitFor();
  assert.notEqual(await id("desk-cap-2").getAttribute("title"), "Новых событий нет");
  await front(page, 2);
  await page.locator(".sd-task", { hasText: "Тихонов" }).first().click();
  await id("option-0").waitFor();
  await shot(page, "23-hall-failed-task");

  // Пять пауз, шестая спрашивает подтверждение; окна держат фокус и закрывают фон.
  for (let i = 0; i < 5; i += 1) {
    await id("desk-dock-pause").click();
    await id("desk-resume").waitFor();
    if (i === 0) {
      for (let n = 0; n < 6; n += 1) await page.keyboard.press("Tab");
      assert.ok(await page.evaluate(() => Boolean(document.activeElement?.closest(".sd-dialog")) && document.querySelector(".sd-stage").inert), "фокус вышел из окна паузы");
      await page.keyboard.press("Escape");
    } else await id("desk-resume").click();
    await id("desk-resume").waitFor({ state: "detached" });
  }
  await id("desk-dock-pause").click();
  await id("desk-finish-confirm").waitFor();
  await page.keyboard.press("Escape");
  await id("desk-finish-confirm").waitFor({ state: "detached" });
  await id("desk-dock-pause").click();
  await id("desk-finish-confirm").click();
  await id("desk-results").waitFor();
  assert.ok((await page.locator(".sd-summary").innerText()).includes("ограничения по паузам"), "итог не называет причину");
  await shot(page, "24-pause-limit");

  await context.unroute("**/assets/*.js", block);
  await page.reload();
  await page.locator(".store-hall").waitFor({ timeout: 60_000 });
  await context.close();

  // «Повторить» на сломанном зале возвращает его.
  const again = await join(browser, base, staff, "Приёмка Г. З.", {}, (ctx) => ctx.route("**/assets/*.js", block));
  await start(again.page);
  await front(again.page, 1);
  await again.page.getByTestId("desk-hall-failed").waitFor({ timeout: 30_000 });
  await again.context.unroute("**/assets/*.js", block);
  await again.page.getByTestId("desk-hall-failed").getByRole("button", { name: "Повторить" }).click();
  await again.page.locator(".store-hall").waitFor({ timeout: 60_000 });
  assert.equal(await again.page.getByTestId("desk-hall-failed").count(), 0);
  await again.context.close();
}

/** Модуль зала завис: «К работе» доступна не позже чем через 5 секунд. */
async function hungHall(browser, base, staff) {
  const hang = async (route) => {
    const response = await route.fetch();
    if (!isHallModule(await response.text())) await route.fulfill({ response });
  };
  const { context, page } = await join(browser, base, staff, "Приёмка Д. З.", {}, (ctx) => ctx.route("**/assets/*.js", hang));
  await page.getByTestId("desk-start").waitFor({ timeout: 60_000 });
  const shown = Date.now();
  await start(page);
  assert.ok(Date.now() - shown < 8000, `«К работе» ждала ${Date.now() - shown} мс`);
  await front(page, 1);
  await page.getByText("Загружаю зал").waitFor();
  await shot(page, "25-hall-hung");
  // Зависший, но не упавший модуль: через 20 секунд говорим «дольше обычного», а не «не загрузился».
  await page.getByText("Зал загружается дольше обычного, задачи приходят на дашборд").waitFor({ timeout: 30_000 });
  assert.equal(await page.getByText("Зал не загрузился").count(), 0);
  await shot(page, "25-hall-slow");
  await context.close();
}

/** Счётчики смены не наезжают на соседей в шапке. */
async function assertHeaderFits(page) {
  const over = await page.locator(".sd .sd-day > .sd-row").evaluate((row) => row.scrollWidth - row.clientWidth);
  assert.ok(over <= 0, `шапка стола не помещается на ${over}px`);
}

/** off или узкое окно: прежний экран, и ничего из зала по сети не идёт. */
async function oldScreen(browser, base, staff, size, label) {
  const config = await staff.create(label);
  // Подмена флага из окна в production-сборке не действует: экран остаётся прежним.
  const override = label === "off" ? (ctx) => ctx.addInitScript(() => { window.__DNS_STORE_SCENE__ = "on"; }) : undefined;
  const { context, page, errors, requests } = await participant(browser, base, config.accessCode, size, override);
  await page.getByTestId("button-end").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(4000);
  await shot(page, label);
  assert.equal(await page.getByTestId("shift-desk").count(), 0, `${label}: открылся новый вид`);
  assert.deepEqual(requests.filter((url) => HALL_FILES.test(url)), [], `${label}: грузятся материалы зала`);
  assert.deepEqual(errors, [], errors.join("\n"));
  await context.close();
}

const browser = await chromium.launch({ executablePath, args: ["--no-proxy-server", "--autoplay-policy=no-user-gesture-required"] });
try {
  for (const storeScene of ["on", "off"]) {
    const server = await startServer(storeScene);
    try {
      const staff = await staffSession(browser, server.base);
      if (storeScene === "on") {
        await oldScreen(browser, server.base, staff, { width: 1000, height: 700 }, "narrow");
        await playShift(browser, server.base, staff);
        for (const scenario of [callOverDialog, visitorFlow, lostAccess, brokenHall, hungHall]) {
          await scenario(browser, server.base, staff);
          console.log(`  ${scenario.name}`);
        }
      } else {
        await oldScreen(browser, server.base, staff, { width, height }, "off");
      }
      await staff.context.close();
      console.log(`STORE_SCENE=${storeScene}: прошло`);
    } finally {
      server.stop();
    }
  }
} finally {
  await browser.close();
}
