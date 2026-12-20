// Gathers the author pictures a page asks for in the same moment into one request. Each post used to load its
// author's whole profile just to show a small picture, so a page of posts made one slow request per author.
type AuthorPictureAnswer = { avatar_url: string | null; mediaId: string | null };
type Load = (usernames: string[]) => Promise<Record<string, AuthorPictureAnswer>>;
type Waiting = { resolve: (answer: AuthorPictureAnswer) => void; reject: (error: unknown) => void };

const AUTHOR_PICTURE_BATCH = 40;

export function createAuthorPictureBatcher(load: Load, schedule: (run: () => void) => void = (run) => { setTimeout(run, 0); }) {
  // One queue per viewer: an answer for one account is never handed to another.
  const queues = new Map<string, Map<string, Waiting[]>>();
  const flush = (viewer: string) => {
    const queue = queues.get(viewer);
    queues.delete(viewer);
    if (!queue) return;
    const names = [...queue.keys()];
    for (let start = 0; start < names.length; start += AUTHOR_PICTURE_BATCH) {
      const part = names.slice(start, start + AUTHOR_PICTURE_BATCH);
      load(part).then(
        (answers) => { for (const name of part) for (const waiting of queue.get(name) ?? []) waiting.resolve(answers[name] ?? { avatar_url: null, mediaId: null }); },
        (error: unknown) => { for (const name of part) for (const waiting of queue.get(name) ?? []) waiting.reject(error); },
      );
    }
  };
  return (viewer: string, username: string) => new Promise<AuthorPictureAnswer>((resolve, reject) => {
    let queue = queues.get(viewer);
    if (!queue) { queue = new Map(); queues.set(viewer, queue); schedule(() => flush(viewer)); }
    const waiting = queue.get(username) ?? [];
    waiting.push({ resolve, reject });
    queue.set(username, waiting);
  });
}
