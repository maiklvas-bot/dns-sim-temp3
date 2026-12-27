/**
 * Один код входа — два вида игры. Сначала матч ЗРД: у его входа нет лимита попыток,
 * поэтому код матча не тратит попытку входа в живую сессию.
 */
export async function joinByCode<S, L>(join: {
  joinZrd: () => Promise<S>;
  joinLive: () => Promise<L>;
}): Promise<{ kind: "zrd"; seat: S } | { kind: "live"; session: L }> {
  try {
    return { kind: "zrd", seat: await join.joinZrd() };
  } catch {
    return { kind: "live", session: await join.joinLive() };
  }
}
