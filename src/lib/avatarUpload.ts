/** Every avatar is a new object; upsert would require an unnecessary storage SELECT grant. */
export const AVATAR_UPLOAD_OPTIONS = { upsert: false } as const;
export function uploadFailure(error: { message: string; statusCode?: string }): string {
  if (/row.level security|accessdenied|unauthorized|permission/i.test(error.message) || error.statusCode === '403') {
    return 'Your picture could not be uploaded because access was refused. Your edits are still here; sign in again and retry.';
  }
  if (/network|fetch|connection|timeout/i.test(error.message)) return 'The connection was interrupted. Your edits are still here; try again.';
  if (/size|large|limit/i.test(error.message)) return 'The picture exceeds the upload limit. Choose a smaller image and try again.';
  return 'Picture upload failed. Your edits are still here; try again. If it continues, contact Help.';
}
