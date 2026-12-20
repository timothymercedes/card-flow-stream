import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { z } from 'zod';
import type { AuthorPicture } from './personalProfileVisitor.server';

// Public endpoint: the caller is identified only from a verified bearer token,
// and every permission is re-derived on the server for each request.
export const loadPersonalVisitor = createServerFn({ method: 'POST' })
  .inputValidator((input: { username: string; cursor?: number }) => z.object({ username: z.string().min(1).max(40), cursor: z.number().int().min(0).max(10000).optional() }).parse(input))
  .handler(async ({ data }) => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    // A closed gate looks exactly like a private or missing profile.
    try { s.assertIsolatedPersonalProfile(request); } catch { return s.UNAVAILABLE; }
    const db = await s.admin();
    return s.loadVisitorProfile(db, await s.optionalViewer(db, request), data.username, data.cursor);
  });

// The small author pictures of a page of posts, asked for together. Public like the profile read above: the viewer
// comes only from a verified bearer token and each picture's permission is re-derived on the server.
export const loadAuthorPictures = createServerFn({ method: 'POST' })
  .inputValidator((input: { usernames: string[] }) => z.object({ usernames: z.array(z.string().min(1).max(40)).min(1).max(40) }).parse(input))
  .handler(async ({ data }) => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    // Where the personal-profile release is closed, the member's own gated picture is not named; the profile photo
    // the rest of the app already shows is still returned, with the same hidden and blocked checks.
    let released = true;
    try { s.assertIsolatedPersonalProfile(request); } catch { released = false; }
    const db = await s.admin();
    const viewer = await s.optionalViewer(db, request);
    const names = [...new Set(data.usernames)];
    const found = await Promise.all(names.map((name) => s.loadAuthorPicture(db, viewer, name).catch(() => ({ avatar_url: null, mediaId: null }))));
    return Object.fromEntries(names.map((name, index) => [name, released ? found[index]! : { avatar_url: found[index]!.avatar_url, mediaId: null }])) as Record<string, AuthorPicture>;
  });

export const interactPersonalVisitor = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ post_id: z.string().uuid(), kind: z.enum(['react', 'comment']), value: z.boolean().optional(), content: z.string().trim().min(1).max(2000).optional() }).parse(input))
  .handler(async ({ data }) => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    s.assertIsolatedPersonalProfile(request);
    const db = await s.admin();
    const viewer = await s.optionalViewer(db, request);
    if (!viewer) throw new Error('Sign in to interact.');
    if (data.kind === 'comment' && !data.content) throw new Error('Comment text required.');
    return s.visitorInteract(db, viewer, data.post_id, data.kind === 'react' ? { kind: 'react', value: !!data.value } : { kind: 'comment', content: data.content! });
  });

// Staff Portal only (never called from an ordinary profile page).
// Staff may open a private profile only after submitting a reason. The database decides (role, sign-in, reason) and
// records the request, granted or refused, before anything is read; the access then lasts 30 minutes without activity.
export const staffOpenPrivateProfile = createServerFn({ method: 'POST' })
  .inputValidator((input: unknown) => z.object({ username: z.string().min(1).max(40), reason: z.string().trim().min(1).max(1000) }).parse(input))
  .handler(async ({ data }) => {
    const request = getRequest();
    const s = await import('./personalProfileVisitor.server');
    const closed = { ...s.UNAVAILABLE, visits: 0, session: null as string | null, expiresAt: null as string | null, denied: null as string | null };
    try { s.assertIsolatedPersonalProfile(request); } catch { return closed; }
    const db = await s.admin();
    const viewer = await s.optionalViewer(db, request);
    if (!viewer) throw new Error('Sign in required.');
    const target = await s.resolveProfileOwner(db, data.username);
    if (!target) return closed;
    const { requestReadClient } = await import('./securityAccount.server');
    const { openStaffAccess } = await import('./staffAccess.server');
    // Staff Portal rule: the personal staff access code must be unlocked in this sign-in before a private profile opens.
    const caller = requestReadClient(request.headers.get('authorization') ?? '');
    const code = await (caller as any).rpc('staff_code_unlocked');
    if (code.error || code.data !== true) return { ...closed, unavailable: false as const, restricted: true, staff_gate: true, locked: true, denied: (await s.staffRoleOf(db, viewer)) ? 'staff_code_required' : 'not_staff' };
    const opened = await openStaffAccess(requestReadClient(request.headers.get('authorization') ?? '') as never, 'private_profile', target.user_id, `/@${target.username}`, data.reason);
    if (!opened.ok) return { ...closed, unavailable: false as const, restricted: true, staff_gate: true, locked: true, denied: opened.reason };
    const me = await db.from('profiles').select('username').eq('id', viewer).maybeSingle();
    const ins = await db.from('staff_private_access_log').insert({ staff_id: viewer, staff_username: me.data?.username ?? null, staff_role: opened.role, target_user_id: target.user_id, target_username: target.username, page: `/@${target.username}`, reason: data.reason, session_id: opened.session });
    if (ins.error) throw new Error('Access could not be recorded, so the page stays closed.');
    const profile = await s.loadVisitorProfile(db, viewer, data.username, undefined, true);
    return { ...profile, visits: opened.visits, session: opened.session, expiresAt: opened.expiresAt, denied: null as string | null };
  });
