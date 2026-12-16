import { StorageImage, StorageVideo } from '@/components/StorageMedia';
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Shows the photos chosen for a post before they are uploaded. */
export function PersonalPhotoPreviews({ files, onRemove, disabled = false }: { files: File[]; onRemove?: (index: number) => void; disabled?: boolean }) {
  const [items, setItems] = useState<{ file: File; url: string }[]>([]);
  useEffect(() => {
    const next = files.slice(0, 10).filter(file => file.type.startsWith('image/') || file.type.startsWith('video/'))
      .map(file => ({ file, url: URL.createObjectURL(file) }));
    setItems(next);
    return () => next.forEach(item => URL.revokeObjectURL(item.url));
  }, [files]);
  return items.length ? <div className="grid grid-cols-2 gap-3" aria-label="Chosen photos">{items.map((item, index) => <figure key={item.url} className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-md bg-muted">{item.file.type.startsWith('video/') ? <StorageVideo src={item.url} controls playsInline className="h-full w-full object-contain" /> : <StorageImage src={item.url} alt="Chosen photo" className="h-full w-full object-contain" />}{onRemove && <Button type="button" variant="secondary" size="icon" disabled={disabled} className="absolute right-1 top-1" aria-label={`Remove chosen photo ${index + 1}`} title="Remove chosen photo" onClick={() => onRemove(index)}><X /></Button>}</div><figcaption className="break-words text-xs text-muted-foreground">{item.file.name}</figcaption></figure>)}</div> : null;
}