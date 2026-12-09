/** Descriptive merchandise fields only; never prices, valuations or private identifiers. */
export function tradeItemAttributes(category: string | null, details: Record<string, unknown> | null, condition: string | null) {
  const fields: Array<[string, string]> = [['condition', 'Condition'], ['brand', 'Brand'], ['model', 'Model'], ['material', 'Material'], ['color', 'Color'], ['included_accessories', 'Included accessories']];
  const c = (category ?? '').toLowerCase();
  if (/trading|tcg|pokemon|pokémon|magic|yu.?gi|sports.card|lorcana|one.piece/.test(c)) fields.push(['tcg_set', 'Set'], ['tcg_number', 'Card number'], ['tcg_year', 'Year'], ['rarity', 'Rarity'], ['grading_company', 'Grading company'], ['grade', 'Grade']);
  else if (/comic|book/.test(c)) fields.push(['publisher', 'Publisher'], ['issue_number', 'Issue number'], ['publication_year', 'Publication year']);
  else if (/fashion|sneaker|shoe|apparel|cloth/.test(c)) fields.push(['size', 'Size'], ['style', 'Style'], ['colorway', 'Colorway']);
  else if (/electronic|gaming|console|phone|computer/.test(c)) fields.push(['storage', 'Storage'], ['specifications', 'Specifications'], ['working_condition', 'Working condition']);
  else fields.push(['dimensions', 'Dimensions']);
  const values: Record<string, unknown> = { ...details, condition: condition ?? details?.['condition'] };
  return fields.flatMap(([key, label]) => {
    const v = values[key];
    return typeof v === 'string' && v.trim() ? [{ label, value: v.trim().slice(0, 500) }] : typeof v === 'number' && Number.isFinite(v) ? [{ label, value: String(v) }] : [];
  });
}