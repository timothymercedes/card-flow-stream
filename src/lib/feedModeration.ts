import { storyVerdict, type StoryVerdict } from './storyPublish';

/** Legacy moderation returns allowed=true on infrastructure failures. Never trust those fallbacks. */
export function safeFeedVerdict(check: unknown): StoryVerdict {
  if (check && typeof check === 'object') {
    const c = check as { category?: unknown; reason?: unknown; error?: unknown };
    if (c.error || ['unknown', 'error', 'unparsed'].includes(String(c.category).toLowerCase()) ||
      /moderation unavailable|gateway error|unparsed/i.test(String(c.reason ?? ''))) {
      return storyVerdict('image', null);
    }
  }
  return storyVerdict('image', check);
}

export async function retryFeedModeration(
  check: () => Promise<unknown>,
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
  timeoutMs = 6000,
): Promise<StoryVerdict> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        check(), new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); }),
      ]);
      const verdict = safeFeedVerdict(result);
      if (verdict.status !== 'pending') return verdict;
    } catch { /* Retry transient failure, never approve it. */ }
    finally { if (timer) clearTimeout(timer); }
    if (attempt < 2) await wait(500 * 2 ** attempt);
  }
  return storyVerdict('image', null);
}