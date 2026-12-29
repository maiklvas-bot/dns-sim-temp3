/** Проверки живого магазина: сетка проходов, отображение показателей, прогон зала и флаг STORE_SCENE. */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { storeSceneFlag } from "../server/feature-flags";
import { serveStatic } from "../server/static";
import { QueryClient } from "@tanstack/react-query";
import { clearStaffCache } from "../client/src/lib/staff-cache";

assert.equal(storeSceneFlag({}), "on");
for (const value of ["", "on", "1", "false", "0", "выкл"]) {
  assert.equal(storeSceneFlag({ STORE_SCENE: value }), "on", `STORE_SCENE=${JSON.stringify(value)}`);
}
for (const value of ["off", "OFF", "Off", " off ", "off\r"]) {
  assert.equal(storeSceneFlag({ STORE_SCENE: value }), "off", `STORE_SCENE=${JSON.stringify(value)}`);
}
console.log("ок: флаг STORE_SCENE по умолчанию on, выключается только off");

// лицензии раздаются вместе с материалами: полные тексты, а не ссылки
const notices = fs.readFileSync("client/public/THIRD_PARTY_NOTICES.txt", "utf8");
for (const file of ["node_modules/three/LICENSE", "node_modules/lucide-react/LICENSE"]) assert.ok(notices.includes(fs.readFileSync(file, "utf8").trim()), file);
for (const part of ["Copyright (c) 2020 Microsoft", "Copyright (c) 2013-2022 Cole Bemis", "Poly Haven", "ambientCG", "Qwen3-TTS", "Chatterbox", "Piper"]) assert.ok(notices.includes(part), part);
console.log("ок: уведомление о лицензиях на месте");

// отсутствующий файл сборки это 404, а не index.html
const dist = fs.mkdtempSync(path.join(os.tmpdir(), "static-"));
fs.mkdirSync(path.join(dist, "assets"));
fs.writeFileSync(path.join(dist, "index.html"), "<p>страница</p>");
fs.writeFileSync(path.join(dist, "assets", "people-abc.bin"), "люди");
const app = express();
serveStatic(app, dist);
const server = app.listen(0, "127.0.0.1");
await new Promise((done) => server.once("listening", done));
const get = async (url: string) => {
  const r = await fetch(`http://127.0.0.1:${(server.address() as { port: number }).port}${url}`);
  return [r.status, await r.text()];
};
try {
  assert.deepEqual(await get("/assets/people-abc.bin"), [200, "люди"]);
  assert.deepEqual(await get("/assets/people-old.bin"), [404, ""]);
  assert.deepEqual(await get("/assets/sub/none.webp"), [404, ""]);
  assert.deepEqual(await get("/smena/1"), [200, "<p>страница</p>"]);
} finally {
  server.close();
  fs.rmSync(dist, { recursive: true });
}
console.log("ок: /assets отдаёт 404 на отсутствующий файл");

await import("../client/src/features/store-scene/scene/crowd.test");
await import("../client/src/features/store-scene/hall-rules.test");
await import("../client/src/features/store-scene/hall-sim.test");
await import("../client/src/features/store-scene/hall.test");

// Выход сотрудника: служебные данные уходят из кэша, публичный контент остаётся (иначе мелькает прежний вход).
const cache = new QueryClient();
cache.setQueryData(["/api/simulation-content"], { storeScene: "on" });
cache.setQueryData(["/api/staff/me"], { role: "admin" });
cache.setQueryData(["/api/admin/results", 1], { participantName: "x" });
cache.getMutationCache().build(cache, { mutationFn: async () => null });
clearStaffCache(cache);
assert.deepEqual(cache.getQueryCache().getAll().map((query) => query.queryKey), [["/api/simulation-content"]]);
assert.equal(cache.getMutationCache().getAll().length, 0);
console.log("ок: выход сотрудника сохраняет в кэше только контент симуляции");
