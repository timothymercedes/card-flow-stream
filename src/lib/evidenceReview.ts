/** Independent review: evidence may be reviewed by any staff member except the one who uploaded it. */
export function evidenceReviewAllowed(uploadedBy: string | null | undefined, reviewerId: string): boolean {
  return !!reviewerId && uploadedBy !== reviewerId;
}
