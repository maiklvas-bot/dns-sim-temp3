/** Одна отправка за раз. Просьбу, пришедшую во время отправки, не теряем: finish о ней скажет. */
export function createSingleFlight() {
  let busy = false;
  let skipped = false;
  return {
    /** false — отправка уже идёт */
    start() {
      if (busy) {
        skipped = true;
        return false;
      }
      busy = true;
      skipped = false;
      return true;
    },
    /** true — пока отправляли, просили ещё раз */
    finish() {
      busy = false;
      return skipped;
    },
  };
}
