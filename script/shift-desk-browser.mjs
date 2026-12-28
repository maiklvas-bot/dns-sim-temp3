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
async function participant(browser, base, code, size = { width, height }) {
  const context = await browser.newContext({ viewport: size });
  await context.addInitScript((value) => {
    localStorage.setItem("dns-simcenter-theme", value);
    document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP: ${e.violatedDirective} ${e.blockedURI}`));
  }, theme);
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
  const config = await staff.create("Приёмка С. Т.");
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

  const need = new Set(["missed", "answered", "visitor", "mark", "mail", "chat", "video", "decision", "pause", "reload"]);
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

  const deadline = Date.now() + 330_000;
  let personal = false;
  while (need.size && Date.now() < deadline) {
    await page.waitForTimeout(300);
    assert.equal(await id("desk-results").count(), 0, `смена кончилась раньше проверок: ${[...need]}`);

    if (await id("desk-call").isVisible()) {
      if (need.has("missed")) {
        await shot(page, "04-call");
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
          await page.waitForTimeout(300);
        }
        await shot(page, "05-missed");
      } else {
        await id("call-answer").click();
        await page.waitForTimeout(900);
        done("answered");
        await shot(page, "06-answered");
        await decide("06-answered");
      }
      continue;
    }

    const card = page.locator(".store-hall .who[role=alertdialog]");
    if (!personal && (await card.count())) {
      await front(page, 1);
      await page.waitForTimeout(700);
      if (await card.count()) {
        const heights = await card.locator(".op").evaluateAll((nodes) => nodes.map((node) => node.offsetHeight));
        assert.ok(new Set(heights).size === 1 && heights[0] < 70, `ответы карточки разной высоты или в две строки: ${heights}`);
        await shot(page, "18-personal");
        personal = true;
      }
      continue;
    }

    const listen = page.locator(".store-hall [data-act=listen]");
    if (need.has("visitor") && (await listen.count())) {
      const name = await page.locator(".store-hall .who b").first().innerText();
      await front(page, 1);
      await page.waitForTimeout(2500);
      await shot(page, "07-visitor-hall");
      const cap = await id("desk-cap-2").getAttribute("title");
      assert.ok(!cap.includes(name), `дашборд повторяет сигнал о посетителе: ${cap}`);
      await listen.click();
      await id("option-0").waitFor();
      await page.waitForTimeout(900);
      await shot(page, "08-visitor-dash");
      done("visitor");
      await decide("08-visitor");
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
      const waiting = await page.locator(".store-hall [data-act=listen]").count();
      await page.reload();
      await id("desk-dashboard").waitFor({ timeout: 30_000 });
      await page.waitForTimeout(2500);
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

/** Счётчики смены не наезжают на соседей в шапке. */
async function assertHeaderFits(page) {
  const over = await page.locator(".sd .sd-day > .sd-row").evaluate((row) => row.scrollWidth - row.clientWidth);
  assert.ok(over <= 0, `шапка стола не помещается на ${over}px`);
}

/** off или узкое окно: прежний экран, и ничего из зала по сети не идёт. */
async function oldScreen(browser, base, staff, size, label) {
  const config = await staff.create(label);
  const { context, page, errors, requests } = await participant(browser, base, config.accessCode, size);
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
