/**
 * Привязывает записи и ролики из bootstrap-content.json к уже работающей базе.
 *
 * Пишет только туда, где своей привязки нет, и ничего не перезаписывает.
 * Без `--apply` только показывает, что изменится. При старте сервера не запускается.
 */
import "../server/load-env";
import fs from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { caseCycles, caseSignals, channelItems, mediaAssets, simulationCases } from "../shared/schema";
import bootstrap from "./bootstrap-content.json";

/** Длительности, записанные у видео до появления роликов. Любую другую ввёл владелец. */
const STOCK_DURATIONS: Record<string, string> = { "VIDEO-01": "1:34", "VIDEO-02": "0:58", "VIDEO-03": "0:47", "VIDEO-04": "2:15" };

interface Asset { id: string; name: string; kind: string; mimeType: string; storagePath: string }

/** Правки исходного текста, не затрагивающие произносимое: в старой базе запись всё равно подходит. */
const sameSpeech = (text: string) => text.replace("пойду в DNS —", "пойду в другой магазин —");

async function main() {
  const apply = process.argv.includes("--apply");
  const databasePath = path.resolve(process.env.SQLITE_PATH || "data.db");
  if (!fs.existsSync(databasePath)) throw new Error(`База не найдена: ${databasePath}`);
  const { db } = await import("../server/db");

  const assets = new Map((bootstrap.assets as Asset[]).map((asset) => [asset.id, asset]));
  const planned: string[] = [];
  const skipped: string[] = [];

  /** Заводит запись о файле, если её нет. Возвращает false, когда файла нет на диске или id занят другим. */
  function ensureAsset(asset: Asset, target: string): boolean {
    const file = path.resolve(asset.storagePath.replace(/^library\//, "attached_assets/"));
    if (!fs.existsSync(file)) {
      skipped.push(`${target}: нет файла ${asset.storagePath}`);
      return false;
    }
    const existing = db.select().from(mediaAssets).where(eq(mediaAssets.id, asset.id)).get();
    if (existing && existing.storagePath !== asset.storagePath) {
      skipped.push(`${target}: id ${asset.id} в базе занят другим файлом`);
      return false;
    }
    if (!existing && apply) {
      db.insert(mediaAssets).values({
        id: asset.id,
        name: asset.name,
        kind: asset.kind,
        mimeType: asset.mimeType,
        storagePath: asset.storagePath,
        originalFilename: path.basename(file),
        sizeBytes: fs.statSync(file).size,
      }).run();
    }
    return true;
  }

  function plan(assetId: string | undefined, target: string, blocker: string | null, write: (id: string) => void) {
    const asset = assetId ? assets.get(assetId) : undefined;
    if (!asset) return;
    if (blocker) {
      skipped.push(`${target}: ${blocker}`);
      return;
    }
    if (!ensureAsset(asset, target)) return;
    planned.push(`${target} <- ${asset.storagePath}`);
    if (apply) write(asset.id);
  }

  const refreshed: string[] = [];

  db.transaction(() => {
    // Файл в новой версии приложения заменён (имя с хешем содержимого): старый путь своей записи ведёт в пустоту.
    const onDisk = (storagePath: string) => fs.existsSync(path.resolve(storagePath.replace(/^library\//, "attached_assets/")));
    for (const asset of assets.values()) {
      const stored = db.select().from(mediaAssets).where(eq(mediaAssets.id, asset.id)).get();
      if (!stored || stored.storagePath === asset.storagePath) continue;
      if (!stored.storagePath.startsWith("library/media/") || onDisk(stored.storagePath) || !onDisk(asset.storagePath)) continue;
      refreshed.push(`${asset.id}: ${stored.storagePath} -> ${asset.storagePath}`);
      if (apply) db.update(mediaAssets).set({ storagePath: asset.storagePath }).where(eq(mediaAssets.id, asset.id)).run();
    }

    for (const source of bootstrap.cases as any[]) {
      const row = db.select().from(simulationCases).where(eq(simulationCases.id, source.id)).get();
      source.cycles.forEach((cycle: any, index: number) => {
        const number = index + 1;
        const assetId: string | undefined = index === 0 ? source.audioAssetId : cycle.audioAssetId;
        if (!assetId) return;
        const target = `${source.id}, этап ${number}`;
        const stored = db.select().from(caseCycles)
          .where(and(eq(caseCycles.caseId, source.id), eq(caseCycles.cycleNumber, number))).get();
        if (!row || !stored) {
          skipped.push(`${target}: нет в базе`);
          return;
        }
        const signal = db.select().from(caseSignals)
          .where(and(eq(caseSignals.cycleId, stored.id), eq(caseSignals.signalRole, "cycle"))).get();
        const bound = stored.audioAssetId || (index === 0 ? row.audioAssetId : null);
        // Запись первого этапа произносит и текст вызова кейса.
        const trigger = index === 0
          ? db.select().from(caseSignals)
            .where(and(eq(caseSignals.caseId, source.id), eq(caseSignals.signalRole, "trigger"))).get()
          : null;
        const triggerChanged = index === 0 && (trigger?.text || "") !== source.trigger.text;
        const blocker = bound
          ? (bound === assetId ? "уже привязано" : `своя запись (${bound})`)
          : triggerChanged || stored.situation !== cycle.situation || sameSpeech(signal?.content || "") !== cycle.signal.content
            ? "текст этапа в базе изменён, запись может не совпасть"
            : null;
        plan(assetId, target, blocker, (id) => {
          if (index === 0) {
            db.update(simulationCases).set({ audioAssetId: id }).where(eq(simulationCases.id, source.id)).run();
          } else {
            db.update(caseCycles).set({ audioAssetId: id }).where(eq(caseCycles.id, stored.id)).run();
          }
        });
      });
    }

    for (const source of bootstrap.videoCases as any[]) {
      const stored = db.select().from(channelItems)
        .where(and(eq(channelItems.id, source.id), eq(channelItems.channelType, "video"))).get();
      if (!stored) {
        skipped.push(`${source.id}: нет в базе`);
        continue;
      }
      // Ролик и картинка делят одну колонку. Заменить можно только пустое место
      // или картинку-заглушку, которая пришла с исходным контентом.
      const bound = stored.imageAssetId;
      const ownDuration = Boolean(stored.duration)
        && stored.duration !== source.duration && stored.duration !== STOCK_DURATIONS[source.id];
      const blocker = bound && bound !== source.imageAssetId
        ? (bound === source.videoAssetId ? "уже привязано" : `своя привязка (${bound})`)
        : stored.audioAssetId
        ? `у видео своё аудио (${stored.audioAssetId}), ролик с другим звуком его заменил бы`
        : stored.body !== source.situation
          ? "текст сообщения в базе изменён, ролик может не совпасть"
          : null;
      if (!blocker && ownDuration) skipped.push(`${source.id}: длительность ${stored.duration} оставлена своя`);
      plan(source.videoAssetId, source.id, blocker, (id) => {
        db.update(channelItems)
          .set({ imageAssetId: id, duration: ownDuration ? stored.duration : source.duration })
          .where(eq(channelItems.id, source.id)).run();
      });
    }
  });

  console.log(`База: ${databasePath}`);
  planned.forEach((line) => console.log(`  + ${line}`));
  refreshed.forEach((line) => console.log(`  ~ путь к файлу ${line}`));
  skipped.forEach((line) => console.log(`  = пропущено ${line}`));
  console.log(apply
    ? `Добавлено: ${planned.length}, пропущено: ${skipped.length}.`
    : `Будет добавлено: ${planned.length}, пропущено: ${skipped.length}. Ничего не изменено; записать: --apply`);
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exit(1);
});
