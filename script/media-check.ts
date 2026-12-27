/**
 * Медиа контента: у каждого этапа своя запись или он в списке этапов без речи,
 * этап без записи не получает чужой голос, media:bind не трогает чужие привязки.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";

/** Этапы, на которых по тексту никто не говорит. */
const SILENT = new Set([
  "CASE-03#3", "CASE-04#3", "CASE-05#2", "CASE-05#3", "CASE-12#3", "CASE-14#2",
]);

const BOOTSTRAP = "script/bootstrap-content.json";
const bootstrap = JSON.parse(readFileSync(BOOTSTRAP, "utf8"));
const assets = new Map<string, any>(bootstrap.assets.map((asset: any) => [asset.id, asset]));
const tempDir = mkdtempSync(path.join(os.tmpdir(), "dns-media-"));
const failures: string[] = [];
let passed = 0;

async function check(name: string, fn: () => unknown | Promise<unknown>) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String((error as Error).message).split("\n").slice(0, 14).join("\n     ")}`);
  }
}

const filePathOf = (asset: any) => asset.storagePath.replace(/^library\//, "attached_assets/");

function bindingOf(caseItem: any, index: number): string | undefined {
  return caseItem.cycles[index].audioAssetId || (index === 0 ? caseItem.audioAssetId : undefined);
}

function run(script: string, database: string, args: string[] = []) {
  const result = spawnSync(process.execPath, ["--import", "tsx", script, ...args], {
    env: { ...process.env, SQLITE_PATH: database },
    encoding: "utf8",
  });
  if (result.status !== 0) throw new Error(`${script} ${args.join(" ")}: код ${result.status}\n${result.stderr || result.stdout}`);
  return result.stdout;
}

function seeded(name: string, sourcePath = BOOTSTRAP) {
  const database = path.join(tempDir, `${name}.db`);
  run("script/migrate-db.ts", database);
  run("script/seed-simulation-content.ts", database, [sourcePath]);
  return database;
}

function query(database: string, sql: string, ...params: unknown[]): any[] {
  const connection = new Database(database);
  try {
    const statement = connection.prepare(sql);
    return statement.reader ? statement.all(...params) : [statement.run(...params)];
  } finally {
    connection.close();
  }
}

/** Все привязки медиа в базе одной строкой на объект. */
function bindings(database: string) {
  return [
    ...query(database, "select 'case:'||id k, audio_asset_id a, image_asset_id i from simulation_cases order by id"),
    ...query(database, "select 'cycle:'||case_id||'#'||cycle_number k, audio_asset_id a, image_asset_id i from case_cycles order by case_id, cycle_number"),
    ...query(database, "select 'item:'||id k, audio_asset_id a, image_asset_id i from channel_items order by id"),
    ...query(database, "select 'asset:'||id k, kind a, storage_path i from media_assets order by id"),
  ];
}

async function main() {
  await check("каждый файл из привязок есть на диске и подходит по виду", () => {
    const refs: Array<[string, string, string]> = [];
    for (const caseItem of bootstrap.cases) {
      caseItem.cycles.forEach((_: unknown, index: number) => {
        const id = bindingOf(caseItem, index);
        if (id) refs.push([`${caseItem.id}#${index + 1}`, id, "audio"]);
      });
    }
    for (const video of bootstrap.videoCases) {
      assert.ok(video.videoAssetId, `${video.id}: нет ролика`);
      refs.push([video.id, video.videoAssetId, "video"]);
    }
    for (const [owner, id, kind] of refs) {
      const asset = assets.get(id);
      assert.ok(asset, `${owner}: нет записи ${id} в assets`);
      assert.equal(asset.kind, kind, `${owner}: ${id}`);
      assert.ok(existsSync(filePathOf(asset)), `${owner}: нет файла ${filePathOf(asset)}`);
    }
    const used = new Set(refs.map(([, id]) => filePathOf(assets.get(id))));
    for (const folder of ["voice", "video"]) {
      for (const file of readdirSync(`attached_assets/media/${folder}`)) {
        assert.ok(used.has(`attached_assets/media/${folder}/${file}`), `файл ни к чему не привязан: ${folder}/${file}`);
      }
    }
  });

  await check("в имени файла медиа хеш его содержимого: кеш на 30 дней не отдаст старую запись", () => {
    for (const folder of ["voice", "video"]) {
      for (const file of readdirSync(`attached_assets/media/${folder}`)) {
        const hash = createHash("sha256").update(readFileSync(`attached_assets/media/${folder}/${file}`)).digest("hex").slice(0, 8);
        assert.ok(file.includes(`.${hash}.`), `${folder}/${file}: хеш ${hash}`);
      }
    }
  });

  await check("сведения о происхождении не раздаются по /library и не называют файлы uploads", () => {
    assert.deepEqual(readdirSync("attached_assets/media").sort(), ["video", "voice"]);
    assert.doesNotMatch(readFileSync("docs/MEDIA_SOURCES.md", "utf8"), /uploads\//);
  });

  await check("у каждого этапа есть запись либо он в списке этапов без речи", () => {
    const wrong: string[] = [];
    for (const caseItem of bootstrap.cases) {
      caseItem.cycles.forEach((_: unknown, index: number) => {
        const key = `${caseItem.id}#${index + 1}`;
        if (Boolean(bindingOf(caseItem, index)) === SILENT.has(key)) wrong.push(key);
      });
    }
    assert.deepEqual(wrong, []);
  });

  const fresh = seeded("fresh");
  let engine: any;

  await check("свежая установка: записи и ролики доходят до контента с верным видом", () => {
    const kinds = query(fresh, "select kind, count(*) n from media_assets where id like 'asset-voice-%' or id like 'asset-video-%' group by kind order by kind");
    assert.deepEqual(kinds, [{ kind: "audio", n: 36 }, { kind: "video", n: 4 }]);
    const videos = query(fresh, "select c.id, m.kind from channel_items c join media_assets m on m.id=c.image_asset_id where c.channel_type='video' order by c.id");
    assert.deepEqual(videos.map((row) => row.kind), ["video", "video", "video", "video"]);
  });

  await check("звонок: каждый этап получает только свою запись, этап без записи молчит", async () => {
    const bundle = path.join(tempDir, "engine.mjs");
    const { build } = await import("esbuild");
    await build({
      stdin: {
        resolveDir: process.cwd(),
        contents: `
          export * from "./client/src/features/simulation-engine/SimulationProviderRuntime";
          export { setSimulationContentSnapshot } from "./client/src/lib/runtime-content";
          export { setNonCriticalAudioSuppressed, stopCurrentAudio, stopVoiceAudio, playAudioImmediate, getDefaultChannelSound, afterCurrentVoice } from "./client/src/data/audio-map";
          export { preloadShiftMedia, preloadCaseMedia } from "./client/src/features/simulation-engine/media/media-preloader";
        `,
      },
      outfile: bundle, bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "silent",
      tsconfig: path.resolve("tsconfig.json"),
      alias: { "@assets": path.resolve("attached_assets") },
      loader: { ".mp3": "dataurl", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".webp": "empty", ".css": "empty" },
      banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
    });
    const dump = path.join(tempDir, "content.ts");
    writeFileSync(dump, `
      import { writeFileSync } from "node:fs";
      import { contentStorage } from ${JSON.stringify(path.resolve("server/content-storage"))};
      writeFileSync(${JSON.stringify(path.join(tempDir, "content.json"))}, JSON.stringify(contentStorage.getPublicContent(false)));
    `);
    run(dump, fresh);
    const content = JSON.parse(readFileSync(path.join(tempDir, "content.json"), "utf8"));
    engine = await import(pathToFileURL(bundle).href) as any;
    engine.setSimulationContentSnapshot(content, content.settings);
    const wrong: string[] = [];
    for (const caseItem of bootstrap.cases) {
      const base = engine.reducer(engine.getInitialState(), {
        type: "BOOTSTRAP_SIMULATION",
        payload: {
          participantName: "media", selectedCaseIds: [caseItem.id], timeLimit: 60,
          enabledChannels: { audio: false, email: false, messenger: false, video: false },
        },
      });
      caseItem.cycles.forEach((_: unknown, index: number) => {
        const state = engine.reducer({ ...base, sessionId: 1, caseQueue: [index] }, { type: "FIRE_SIGNAL" });
        const id = bindingOf(caseItem, index);
        const expected = id ? assets.get(id).publicUrl : null;
        const actual = state.activeSignals[0]?.audioUrl ?? null;
        if (actual !== expected) wrong.push(`${caseItem.id}#${index + 1}: ${actual} вместо ${expected}`);
      });
    }
    assert.deepEqual(wrong, []);
  });

  await check("речь обрывается при ответе и открытии другого события", () => {
    const sounding = new Set<string>();
    (globalThis as any).Audio = class {
      currentTime = 0; volume = 1; loop = false; muted = false; paused = true; ended = false; currentSrc = "";
      constructor(public src: string) {}
      play() { this.paused = false; if (this.src) sounding.add(this.src); return Promise.resolve(); }
      pause() { this.paused = true; sounding.delete(this.src); }
      addEventListener() {}
      removeEventListener() {}
    };
    const voice = assets.get(bootstrap.cases[0].audioAssetId).publicUrl;
    let state = engine.reducer(engine.getInitialState(), {
      type: "BOOTSTRAP_SIMULATION",
      payload: {
        participantName: "media", selectedCaseIds: [bootstrap.cases[0].id], timeLimit: 60,
        enabledChannels: { audio: true, email: true, messenger: true, video: false },
      },
    });
    state = engine.reducer({ ...state, sessionId: 1, caseQueue: [0] }, { type: "FIRE_SIGNAL" });
    const signal = state.activeSignals[0];
    const open = () => {
      engine.stopCurrentAudio();
      engine.reducer(state, { type: "SELECT_SIGNAL", payload: signal.id });
      assert.ok(sounding.has(voice), "речь звонка не заиграла");
    };

    open();
    engine.reducer(state, {
      type: "SUBMIT_DECISION",
      payload: {
        sourceType: "main_case", contentId: signal.caseId, signal,
        option: signal.options[0], timestamp: "2026-01-01T00:00:00.000Z",
      },
    });
    assert.ok(!sounding.has(voice), "после ответа речь продолжается");
    for (const type of ["OPEN_EMAIL", "OPEN_MESSENGER", "OPEN_VIDEO"]) {
      open();
      engine.reducer(state, { type, payload: "x" });
      assert.ok(!sounding.has(voice), `${type}: речь продолжается`);
    }
    engine.stopCurrentAudio();
    // звонок открыт поверх идущего ролика
    engine.setNonCriticalAudioSuppressed(true);
    engine.reducer(state, { type: "SELECT_SIGNAL", payload: signal.id });
    assert.ok(sounding.has(voice), "поверх ролика речь звонка не заиграла");
  });

  await check("звонящий ждёт конца речи, новый перебивает", async () => {
    const made: any[] = [];
    (globalThis as any).Audio = class {
      currentTime = 0; volume = 1; loop = false; muted = false; paused = true; ended = false; currentSrc = "";
      private listeners = new Map<string, Set<() => void>>();
      constructor(public src: string) { made.push(this); }
      play() { this.paused = false; return Promise.resolve(); }
      // как в браузере: событие pause приходит после возврата из вызвавшего кода
      pause() { if (this.paused) return; this.paused = true; queueMicrotask(() => this.emit("pause")); }
      finish() { this.paused = true; this.ended = true; this.emit("ended"); }
      emit(type: string) { [...(this.listeners.get(type) || [])].forEach((listener) => listener()); }
      addEventListener(type: string, listener: () => void) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(listener);
      }
      removeEventListener(type: string, listener: () => void) { this.listeners.get(type)?.delete(listener); }
    };
    const ringing = () => made.some((audio) => audio.loop && !audio.paused);
    const call = (id: string, arrivedAt: number, acknowledgedAt: number | null = null) =>
      ({ id, arrivedAt, acknowledgedAt, isAcknowledged: acknowledgedAt !== null, isExpired: false });
    const listening = call("a", 10, 30);
    const speak = () => {
      engine.stopCurrentAudio();
      return engine.playAudioImmediate("/voice.mp3", 1);
    };

    let voice = speak();
    let cancel = engine.ringPendingCall([listening, call("b", 20)], "a");
    assert.ok(!ringing() && !voice.paused, "прежний звонок перебил речь");
    voice.finish();
    assert.ok(ringing(), "после речи прежний звонок не зазвонил");
    cancel();

    voice = speak();
    cancel = engine.ringPendingCall([listening, call("b", 20), call("c", 40)], "a");
    assert.ok(ringing() && voice.paused, "новый звонок не перебил речь");
    cancel();

    // речь оборвали открытием письма — ожидающий звонок возвращается
    voice = speak();
    cancel = engine.ringPendingCall([listening, call("b", 20)], "a");
    engine.stopVoiceAudio();
    await Promise.resolve();
    assert.ok(ringing(), "после обрыва речи звонок не вернулся");
    cancel();

    // речь оборвал ролик — поверх него не звоним
    voice = speak();
    cancel = engine.ringPendingCall([listening, call("b", 20)], "a");
    engine.setNonCriticalAudioSuppressed(true);
    await Promise.resolve();
    assert.ok(voice.paused && !ringing(), "звонок зазвонил поверх ролика");
    engine.setNonCriticalAudioSuppressed(false);
    await Promise.resolve();
    assert.ok(ringing(), "после ролика ждущий звонок не зазвонил");
    cancel();

    voice = speak();
    engine.ringPendingCall([listening, call("b", 20)], "a")();
    voice.finish();
    assert.ok(!ringing(), "отменённый звонок зазвонил");
    assert.equal(engine.ringPendingCall([listening], "a"), null);
    engine.stopCurrentAudio();
  });

  await check("запись не загрузилась или не запустилась: ждущий звонок не молчит", async () => {
    for (const failure of ["rejected", "error"] as const) {
      const made: any[] = [];
      (globalThis as any).Audio = class {
        currentTime = 0; volume = 1; loop = false; muted = false; paused = true; ended = false; currentSrc = ""; error: unknown = null;
        private listeners = new Map<string, Array<() => void>>();
        constructor(public src: string) { made.push(this); }
        play() {
          this.paused = false;
          if (this.src !== "/broken.mp3" || failure === "error") return Promise.resolve();
          // отказ приходит позже: до него элемент числится играющим
          return Promise.resolve().then(() => { this.paused = true; throw new Error("NotAllowedError"); });
        }
        pause() { this.paused = true; }
        fail() { this.error = {}; (this.listeners.get("error") || []).forEach((listener) => listener()); }
        addEventListener(type: string, listener: () => void) { this.listeners.set(type, [...(this.listeners.get(type) || []), listener]); }
        removeEventListener(type: string, listener: () => void) {
          this.listeners.set(type, (this.listeners.get(type) || []).filter((item) => item !== listener));
        }
      };
      engine.stopCurrentAudio();
      engine.playAudioImmediate("/broken.mp3", 1);
      let rang = 0;
      const cancel = engine.afterCurrentVoice(() => { rang += 1; });
      if (failure === "error") made[made.length - 1].fail();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.equal(rang, 1, `${failure}: звонок не зазвонил`);
      cancel();
      engine.stopCurrentAudio();
    }
  });

  await check("короткий сигнал письма и сообщения без записи доигрывает при открытии", () => {
    const sounding = new Set<string>();
    (globalThis as any).Audio = class {
      currentTime = 0; volume = 1; loop = false; muted = false; paused = true; ended = false; currentSrc = "";
      constructor(public src: string) {}
      play() { this.paused = false; sounding.add(this.src); return Promise.resolve(); }
      pause() { this.paused = true; sounding.delete(this.src); }
      addEventListener() {}
      removeEventListener() {}
    };
    for (const [type, channel] of [["OPEN_EMAIL", "email"], ["OPEN_MESSENGER", "messenger"]] as const) {
      engine.stopCurrentAudio();
      const chime = engine.getDefaultChannelSound(channel);
      engine.playAudioImmediate(chime, 1);
      engine.reducer(engine.getInitialState(), { type, payload: "x" });
      assert.ok(sounding.has(chime), `${type}: сигнал оборван`);
    }
    engine.stopCurrentAudio();
  });

  await check("предзагрузка: ролики — метаданными, голоса только ближайших кейсов", () => {
    const loaded: Array<{ tag: string; src: string; preload: string }> = [];
    const element = (tag: string) => {
      const item = { tag, src: "", preload: "", load() {} };
      loaded.push(item);
      return item;
    };
    (globalThis as any).window = globalThis;
    (globalThis as any).document = { createElement: element };
    (globalThis as any).Image = class { constructor() { return element("img") as any; } };
    try {
      const content = JSON.parse(readFileSync(path.join(tempDir, "content.json"), "utf8"));
      engine.preloadShiftMedia(content.assets, content.cases, ["no-such-sound"]);
      assert.deepEqual(loaded.filter((item) => item.tag === "audio").map((item) => item.src), []);
      const videos = loaded.filter((item) => item.tag === "video");
      assert.equal(videos.length, 4);
      assert.deepEqual([...new Set(videos.map((item) => item.preload))], ["metadata"]);
      engine.preloadCaseMedia(content.cases[0]);
      assert.deepEqual(
        loaded.filter((item) => item.tag === "audio").map((item) => item.src.split("/").pop()!.split(".")[0]).sort(),
        ["case-01-1", "case-01-2", "case-01-3"],
      );
    } finally {
      delete (globalThis as any).window;
      delete (globalThis as any).document;
    }
  });

  await check("media:bind: показ ничего не меняет, чужое не перезаписывается, повтор пуст", () => {
    const stripped = structuredClone(bootstrap);
    stripped.assets = stripped.assets.filter((asset: any) => asset.kind === "image");
    for (const caseItem of stripped.cases) {
      delete caseItem.audioAssetId;
      caseItem.cycles.forEach((cycle: any) => delete cycle.audioAssetId);
    }
    const oldDurations: Record<string, string> = { "VIDEO-01": "1:34", "VIDEO-02": "0:58", "VIDEO-03": "0:47", "VIDEO-04": "2:15" };
    for (const video of stripped.videoCases) {
      delete video.videoAssetId;
      video.duration = oldDurations[video.id];
    }
    // Рабочая база установлена с прежней фразой клиента в CASE-08: запись к этапу всё равно подходит.
    const changed = stripped.cases.find((item: any) => item.id === "CASE-08").cycles[1].signal;
    assert.match(changed.content, /пойду в другой магазин —/);
    changed.content = changed.content.replace("пойду в другой магазин —", "пойду в DNS —");
    const source = path.join(tempDir, "old-bootstrap.json");
    writeFileSync(source, JSON.stringify(stripped));
    const database = seeded("old", source);

    query(database, "insert into media_assets(id,name,kind,mime_type,storage_path) values('own-audio','own','audio','audio/mpeg','uploads/own.mp3')");
    query(database, "update simulation_cases set audio_asset_id='own-audio' where id='CASE-01'");
    query(database, "update case_cycles set audio_asset_id='own-audio' where case_id='CASE-02' and cycle_number=2");
    query(database, "update case_cycles set situation='текст переписан' where case_id='CASE-06' and cycle_number=2");
    query(database, "update channel_items set image_asset_id='asset-signal-boss' where id='VIDEO-02'");

    query(database, "update case_signals set text='текст вызова переписан' where case_id='CASE-07' and signal_role='trigger'");
    query(database, "update channel_items set audio_asset_id='own-audio' where id='VIDEO-03'");
    query(database, "update channel_items set duration='5:00' where id='VIDEO-04'");

    const before = bindings(database);
    const preview = run("script/bind-media.ts", database);
    assert.deepEqual(bindings(database), before, "режим показа изменил базу");
    assert.match(preview, /будет добавлено: 34\b/i);

    run("script/bind-media.ts", database, ["--apply"]);
    const after = new Map(bindings(database).map((row) => [row.k, row]));
    assert.equal(after.get("case:CASE-01").a, "own-audio");
    assert.equal(after.get("cycle:CASE-02#2").a, "own-audio");
    assert.equal(after.get("cycle:CASE-06#2").a, null, "к переписанному тексту запись не привязывается");
    assert.equal(after.get("item:VIDEO-02").i, "asset-signal-boss");
    assert.equal(after.get("cycle:CASE-01#2").a, "asset-voice-case-01-2");
    assert.equal(after.get("case:CASE-02").a, "asset-voice-case-02-1");
    assert.equal(after.get("cycle:CASE-08#2").a, "asset-voice-case-08-2");
    assert.equal(after.get("case:CASE-07").a, null, "текст вызова переписан: запись первого этапа не привязывается");
    assert.equal(after.get("item:VIDEO-03").i, "asset-signal-video", "у видео своё аудио: ролик не привязывается");
    const durations = Object.fromEntries(query(database, "select id, duration from channel_items where channel_type='video'").map((row) => [row.id, row.duration]));
    assert.equal(durations["VIDEO-01"], "0:13");
    assert.equal(durations["VIDEO-04"], "5:00", "своя длительность перезаписана");
    assert.equal(after.get("item:VIDEO-01").i, "asset-video-01");
    for (const row of before) {
      if (row.k.startsWith("case:") || row.k.startsWith("cycle:")) assert.equal(after.get(row.k).i, row.i, `${row.k}: картинка изменилась`);
    }

    const applied = bindings(database);
    const second = run("script/bind-media.ts", database, ["--apply"]);
    assert.deepEqual(bindings(database), applied, "повтор изменил базу");
    assert.match(second, /добавлено: 0\b/i);

    // файл в новой версии приложения заменён: у своей записи обновляется путь, привязки не меняются
    const current = assets.get("asset-voice-case-01-2").storagePath;
    query(database, "update media_assets set storage_path='library/media/voice/case-01-2.00000000.mp3' where id='asset-voice-case-01-2'");
    run("script/bind-media.ts", database, ["--apply"]);
    assert.equal(query(database, "select storage_path p from media_assets where id='asset-voice-case-01-2'")[0].p, current);
  });
}

main()
  .catch((error) => { failures.push(String(error)); console.error(error); })
  .finally(() => {
    rmSync(tempDir, { recursive: true, force: true });
    console.log(`\nМедиа: пройдено ${passed}, провалено ${failures.length}`);
    process.exit(failures.length ? 1 : 0);
  });
