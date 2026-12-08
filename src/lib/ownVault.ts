// The signed-in member's own Vault records, including the private money details (what they paid, values).
// Reads go through the owner-only database function my_vault_cards() when it exists, because the Vault privacy
// lock removes direct access to money columns for everyone. Until that lock is applied the function is absent,
// so the same read falls back to the member's own rows. Callers shape the read once and it serves both paths.
type ReadError = { code?: string; message?: string } | null;
type ReadResult<R> = { data: R | null; error: ReadError };
type Source = { select: (columns?: string) => any };
// The generated client only accepts function and table names it already knows; this accepts any client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { rpc: (...args: any[]) => unknown; from: (...args: any[]) => unknown };

const MISSING_FUNCTION = new Set(["PGRST202", "42883"]);
export function ownVaultFunctionMissing(error: ReadError): boolean {
  return !!error && MISSING_FUNCTION.has(error.code ?? "");
}

let functionAbsent = false;
/** Test hook: forget what an earlier read learned. */
export function resetOwnVaultSource() { functionAbsent = false; }

/**
 * shape receives the source to read from and must filter by the member's own id itself, e.g.
 * (src) => src.select("id,name,estimated_value").eq("user_id", userId)
 */
export async function readOwnVault<R>(db: Db, shape: (source: Source) => PromiseLike<ReadResult<R>>): Promise<ReadResult<R>> {
  if (!functionAbsent) {
    const viaFunction = await shape(db.rpc("my_vault_cards") as Source);
    if (!ownVaultFunctionMissing(viaFunction.error)) return viaFunction;
    functionAbsent = true;
  }
  return shape(db.from("vault_cards") as Source);
}
