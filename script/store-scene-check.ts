/** Проверки живого магазина: сетка проходов, отображение показателей, прогон зала и флаг STORE_SCENE. */
import assert from "node:assert/strict";
import { storeSceneFlag } from "../server/feature-flags";

assert.equal(storeSceneFlag({}), "off");
assert.equal(storeSceneFlag({ STORE_SCENE: "off" }), "off");
assert.equal(storeSceneFlag({ STORE_SCENE: "1" }), "off");
assert.equal(storeSceneFlag({ STORE_SCENE: "on" }), "on");
console.log("ок: флаг STORE_SCENE по умолчанию off");

await import("../client/src/features/store-scene/scene/crowd.test");
await import("../client/src/features/store-scene/scene/mapping.test");
await import("../client/src/features/store-scene/hall-sim.test");
await import("../client/src/features/store-scene/hall.test");
