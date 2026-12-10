import { useEffect, useState } from 'react';

/** Shows the photos chosen for a post before they are uploaded. */
export function PersonalPhotoPreviews({ files }: { files: File[] }) {
  const [items, setItems] = useState<{ file: File; url: string }[]>([]);
  useEffect(() => {
    const next = files.slice(0, 10).filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'))
      .map(file => ({ file, url: URL.createObjectURL(file) }));
    setItems(next);
    return () => next.forEach(item => URL.revokeObjectURL(item.url));
  }, [files]);
  return items.length ? <div className="grid grid-cols-2 gap-3" aria-label="Chosen photos">{items.map(item => <figure key={item.url} className="min-w-0"><div className="aspect-square overflow-hidden rounded-md bg-muted">{item.file.type.startsWith('video/') ? <video src={item.url} controls playsInline className="h-full w-full object-contain" /> : <img src={item.url} alt="Chosen photo" className="h-full w-full object-contain" />}</div><figcaption className="break-words text-xs text-muted-foreground">{item.file.name}</figcaption></figure>)}</div> : null;
}