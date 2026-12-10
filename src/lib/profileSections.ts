import type { PersonalProfileTab } from './personalProfilePreview';

/** Existing content identities stay stable; only their presentation is reorganized. */
export const PROFILE_SECTIONS: ReadonlyArray<{ id: PersonalProfileTab; label: string }> = [
  { id: 'Posts', label: 'Timeline' },
  { id: 'Stories', label: 'Stories' },
  { id: 'Videos', label: 'Reels' },
  { id: 'Vault', label: 'Public Vault' },
  { id: 'Photos', label: 'Photos' },
  { id: 'About', label: 'About' },
  { id: 'Collectibles', label: 'Showcase' },
  { id: 'Activity', label: 'Activity' },
];

export function profileSectionLabel(id: PersonalProfileTab): string {
  return PROFILE_SECTIONS.find(section => section.id === id)?.label ?? id;
}