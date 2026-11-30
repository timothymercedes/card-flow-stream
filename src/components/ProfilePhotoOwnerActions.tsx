import { Camera, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Presentation only: never bypass the existing media/retention release gate. */
export function ProfilePhotoOwnerActions({ avatar, onEdit }: { avatar: boolean; onEdit: () => void }) {
  return <>
    <Button variant="outline" onClick={onEdit}>{avatar ? <Camera /> : <Pencil />}{avatar ? 'Change profile picture' : 'Edit caption & audience'}</Button>
    <div className="flex flex-wrap gap-2">
      {avatar && <Button variant="outline" disabled title="Profile-picture captions require protected history to be enabled."><Pencil />Add caption</Button>}
      <Button variant="outline" disabled title="Photo removal is locked until protected deletion history is enabled."><Trash2 />Delete photo</Button>
    </div>
    <p>Photo removal{avatar ? ' and profile-picture captions are' : ' is'} awaiting protected history. No photo will be removed.</p>
  </>;
}