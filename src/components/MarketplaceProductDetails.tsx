import { MARKET_DEPARTMENTS, GENERAL_CONDITIONS, detailFields, type ProductDetails } from '@/lib/marketplaceDepartments';
import { LISTING_CATEGORIES } from '@/lib/listingCategories';
import { VehicleDetailsFields } from '@/components/VehicleDetailsFields';
import { SHOPPING_DEPARTMENTS } from '@/lib/categoryShoppingConfig';
import { isBulkLot, lotFields, setLot, MIN_LOT_COUNT } from '@/lib/bulkLots';

/**
 * part: "classification" shows department, category, condition and the bulk-lot choice; "specifics" shows the
 * department's own detail fields; "all" (default) shows both. omit hides detail fields another control already owns.
 */
export function MarketplaceProductDetails({ department, category, details, onChange, part = 'all', omit = [] }: {
  department: string; category: string; details: ProductDetails;
  onChange: (department: string, category: string, details: ProductDetails) => void;
  part?: 'all' | 'classification' | 'specifics'; omit?: string[];
}) {
  const top = part !== 'specifics', rest = part !== 'classification';
  const fieldClass = 'mt-1 w-full rounded-lg bg-input px-3 py-2 text-sm text-foreground';
  return <div className="space-y-3">
    {top && <label className="block text-xs text-muted-foreground">Department
      <select aria-label="Department" className={fieldClass} value={department} onChange={e => onChange(e.target.value, e.target.value === 'collectibles' ? 'pokemon' : e.target.value, lotFields(details))}>
        {MARKET_DEPARTMENTS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
      </select>
    </label>}
    {top && department === 'collectibles' && <label className="block text-xs text-muted-foreground">Category
      <select aria-label="Product category" className={fieldClass} value={category} onChange={e => onChange(department,e.target.value,details)}>
        {LISTING_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    </label>}
    {top && department !== 'collectibles' && <label className="block text-xs text-muted-foreground">Subcategory
      <select aria-label="Product subcategory" className={fieldClass} value={details.type ?? ''} onChange={e => onChange(department,category,{...details,type:e.target.value})}>
        <option value="">Select subcategory</option>{SHOPPING_DEPARTMENTS.find(d => d.value === department)?.subcategories.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
      </select>
    </label>}
    {top && department !== 'collectibles' && <label className="block text-xs text-muted-foreground">Product condition
      <select aria-label="Product condition" className={fieldClass} value={details.condition ?? ''} onChange={e => onChange(department,category,{...details,condition:e.target.value})}>
        <option value="">Select condition</option>{GENERAL_CONDITIONS.map(c => <option key={c}>{c}</option>)}
      </select>
    </label>}
    {rest && <div className="grid grid-cols-2 gap-3">
      {detailFields(department).filter(k => !(department === 'automotive' && k === 'mileage') && !omit.includes(k)).map(key => <label key={key} className="block text-xs capitalize text-muted-foreground">{key.replaceAll('_',' ')}
        <input aria-label={`Product ${key.replaceAll('_',' ')}`} maxLength={200} type={['year','mileage'].includes(key) ? 'number' : 'text'} min="0" className={fieldClass} value={details[key] ?? ''} onChange={e => onChange(department,category,{...details,[key]:e.target.value})}/>
      </label>)}
    </div>}
    {top && <div className="rounded-xl bg-muted/40 p-3 ring-1 ring-border/60">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" aria-label="Sell as a bulk lot" className="mt-0.5 size-4 accent-primary" checked={isBulkLot(details)} onChange={e => onChange(department, category, setLot(details, e.target.checked, details.lot_count ?? ''))} />
        <span className="min-w-0"><span className="block text-sm font-semibold text-foreground">Sell as a bulk lot</span><span className="block text-xs text-muted-foreground">Several items sold together for one price — for example 200 mixed cards, a box of tools or a bundle of clothes.</span></span>
      </label>
      {isBulkLot(details) && <label className="mt-3 block text-xs text-muted-foreground">How many items are in the lot?
        <input aria-label="Items in the lot" type="number" min={MIN_LOT_COUNT} step="1" inputMode="numeric" placeholder="e.g. 200" className={fieldClass} value={details.lot_count ?? ''} onChange={e => onChange(department, category, setLot(details, true, e.target.value))} />
        <span className="mt-1 block text-[11px]">Show the whole lot in your photos. Lots ship as a package at the real postage cost.</span>
      </label>}
    </div>}
    {rest && department === 'automotive' && <VehicleDetailsFields details={details} fieldClass={fieldClass} onChange={d => onChange(department, category, d)} />}
  </div>;
}