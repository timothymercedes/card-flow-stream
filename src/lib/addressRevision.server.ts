type Db = { from: (table: string) => any };

/** Address counters by order id, or null when the database does not carry the counter (or it could not be read). */
export async function readAddressRevisions(db: Db, orderIds: readonly string[]): Promise<Map<string, number> | null> {
  if (!orderIds.length) return new Map();
  try {
    const { data, error } = await db.from("orders").select("id,ship_address_revision").in("id", [...orderIds]);
    if (error || !Array.isArray(data)) return null;
    const out = new Map<string, number>();
    for (const r of data as { id: string; ship_address_revision?: unknown }[]) {
      const n = Number(r.ship_address_revision);
      if (!Number.isInteger(n) || n < 0) return null;
      out.set(r.id, n);
    }
    return out;
  } catch { return null; }
}

export async function readAddressRevision(db: Db, orderId: string): Promise<number | null> {
  return (await readAddressRevisions(db, [orderId]))?.get(orderId) ?? null;
}
