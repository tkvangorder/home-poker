/** Whole seconds until `deadline` (an ISO timestamp), never negative. */
export function secondsLeft(deadline: string, nowMs: number): number {
  const ms = Date.parse(deadline) - nowMs;
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 1000) : 0;
}

/**
 * Who the table is holding the next deal for, as a sentence. The person at this
 * screen is "you" and comes first.
 */
export function rebuyWaitText(
  userIds: readonly string[],
  displayNames: ReadonlyMap<string, string>,
  currentUserId: string
): string {
  const others = userIds.filter((id) => id !== currentUserId).map((id) => displayNames.get(id) ?? id);
  const names = userIds.includes(currentUserId) ? ['you', ...others] : others;
  if (names.length === 0) return 'Waiting for rebuys';
  const list = names.length <= 2
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Waiting for ${list} to rebuy`;
}
