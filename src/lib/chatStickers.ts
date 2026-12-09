// Stickers in chats are the same set the Story Studio offers. A sticker is sent as its own message and shown
// large, so no new kind of record is needed and every existing rule (edit, unsend, report, search) applies.
import { STORY_STICKERS } from "./stories";

export const CHAT_STICKERS: readonly string[] = STORY_STICKERS;
const SET = new Set(CHAT_STICKERS);
/** True when a message is exactly one sticker from the tray. */
export const isChatSticker = (content: string | null | undefined): boolean => SET.has((content ?? "").trim());
