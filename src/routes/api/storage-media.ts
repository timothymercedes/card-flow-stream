import { createFileRoute } from '@tanstack/react-router';
export const Route=createFileRoute('/api/storage-media')({server:{handlers:{
 GET:async({request})=>(await import('@/lib/storageMedia.server')).serveStorageMedia(request),
 POST:async({request})=>(await import('@/lib/storageMedia.server')).serveStorageMedia(request),
}}});
