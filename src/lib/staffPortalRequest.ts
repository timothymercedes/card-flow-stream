/**
 * Marks a database request as coming from the Staff Portal. The mark grants nothing by itself: the database still
 * requires the staff role, the personal staff code and an account in good standing. Regular pages never send it,
 * so staff browsing the regular site get the same answers as any member.
 */
export const STAFF_PORTAL_HEADER = "x-pb-staff-portal";
export const STAFF_PORTAL_MARK = "1";
