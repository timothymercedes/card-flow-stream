import { z } from "zod";

/** A change the author makes to their own post. Only the fields sent are changed. */
export const postEditInput = z.object({
  source: z.enum(["feed", "personal"]),
  id: z.string().uuid(),
  caption: z.string().max(5000).optional(),
  allowComments: z.boolean().optional(),
  audience: z.enum(["public", "followers", "friends", "only_me"]).optional(),
}).strict();
export type PostEditInput = z.infer<typeof postEditInput>;
export type SavedPost = { id: string; caption: string; allowComments: boolean; audience: string; changed: boolean };
export const NOT_YOUR_POST = "You can only edit your own posts.";
