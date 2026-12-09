import { Link } from '@tanstack/react-router';
import { readFeedGif } from '@/lib/feedGif';
import { gifMessage } from '@/lib/gifs';
import { GifMessage } from '@/components/messaging/GifPicker';

export function FeedCaption({ text }: { text: string }) {
  const post = readFeedGif(text);
  const parts = post.text.split(/(#[\p{L}][\p{L}\p{N}_]{0,49})/gu);
  return <><p className="mt-1 whitespace-pre-wrap break-words text-sm">{parts.map((part, i) =>
    part.startsWith('#') && (i === 0 || !/[\p{L}\p{N}_]$/u.test(parts[i - 1] ?? ''))
      ? <Link key={i} to="/feed" search={{ q: part }} className="font-semibold text-primary hover:underline">{part}</Link> : part)}</p>{post.gifId && <div className="mt-2"><GifMessage content={gifMessage(post.gifId)} /></div>}</>;
}