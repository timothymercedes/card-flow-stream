// Creating a show row. The id is chosen up front and the database is NOT asked to hand the new row back:
// the private-show read rule looks a show up by its id, and a row cannot be seen by that lookup inside the
// same request that creates it, so "create and read back" is refused for every seller. Callers only need the id.
export type ShowInsert = (row: Record<string, unknown>) => PromiseLike<{ error: { message: string; code?: string } | null }>;
export type CreatedShow = { data: { id: string }; error: null } | { data: null; error: { message: string; code?: string } };

export async function createShow(insert: ShowInsert, row: Record<string, unknown>, newId: () => string = () => crypto.randomUUID()): Promise<CreatedShow> {
  const id = newId();
  const { error } = await insert({ ...row, id });
  return error ? { data: null, error } : { data: { id }, error: null };
}
