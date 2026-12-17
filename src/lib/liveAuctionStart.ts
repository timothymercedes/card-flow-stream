/** Hold the start lock while checking the broadcast; refused checks release it. */
export async function reserveReadyAuctionStart(
  reserve: () => boolean,
  ready: () => Promise<boolean>,
  release: () => void,
  alreadyReserved = false,
): Promise<boolean> {
  if (!alreadyReserved && !reserve()) return false;
  try {
    if (await ready()) return true;
  } catch {
    // An unavailable check must not leave the start control locked.
  }
  release();
  return false;
}

/** A refused or failed round must leave its queue card available to retry. */
export async function launchQueuedAuction(
  start: () => Promise<boolean>,
  markLaunched: () => Promise<void>,
): Promise<boolean> {
  if (!(await start())) return false;
  await markLaunched();
  return true;
}