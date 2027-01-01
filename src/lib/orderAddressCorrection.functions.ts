import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { correctOrderAddress, type AddressCorrectionOrder } from './orderAddressCorrection';
import { validateEasyPostAddress } from './easypost.server';

// Length limits only: what the buyer typed is judged in the handler, so every refusal reaches them as a plain sentence.
const Input = z.object({
  orderId: z.string().uuid(), name: z.string().trim().min(1).max(120), street: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(60), zip: z.string().trim().min(1).max(20), country: z.string().trim().min(2).max(60),
}).strict();

const ORDER = 'id,buyer_id,payment_status,status,tracking_number,label_transaction_id,label_url,label_purchased_at,label_purchase_started_at,envelope_mailed_at,shipped_at,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country,amount,shipping_amount,tax_cents,taxable_subtotal_cents,tax_jurisdiction,delivery_choice';

export const correctOrderDeliveryAddress = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const db = supabaseAdmin as any;
    const result = await correctOrderAddress({
      now: () => new Date().toISOString(),
      loadOrder: async (id) => { const { data: row, error } = await db.from('orders').select(ORDER).eq('id', id).maybeSingle(); if (error) throw new Error('order read'); return (row as AddressCorrectionOrder | null) ?? null; },
      validate: async (a) => {
        const checked = await validateEasyPostAddress({ name: a.ship_name, street1: a.ship_address, city: a.ship_city, state: a.ship_state, zip: a.ship_zip, country: a.ship_country }) as { validation_results?: { is_valid?: boolean } } | null;
        return typeof checked?.validation_results?.is_valid === 'boolean' ? { is_valid: checked.validation_results.is_valid } : null;
      },
      quoteTax: async ({ itemCents, shippingCents, address }) => {
        const { quoteTax } = await import('./tax/taxProvider.server');
        // A price check only: nothing is charged and no decision is written to the Owner's tax record.
        const q = await quoteTax({ preview: true, itemCents, shippingCents, buyerCountry: address.ship_country, buyerState: address.ship_state, buyerPostalCode: address.ship_zip, buyerLine1: address.ship_address, buyerCity: address.ship_city });
        return { taxCents: q.taxCents, jurisdiction: q.jurisdiction };
      },
      audit: async (e) => {
        const { error } = await db.from('audit_logs').insert({ actor_id: e.buyerId, action: 'order_address.corrected', target_type: 'order', target_id: e.orderId, meta: { previous: e.previous, next: e.next, carrier_validated: true, tax_rechecked: e.taxChecked, requested_at: e.at } });
        return !error;
      },
      save: async (orderId, buyerId, read, next, at) => {
        let q = db.from('orders').update({ ...next, ship_address_validated_at: at }).eq('id', orderId).eq('buyer_id', buyerId)
          .eq('payment_status', 'paid').eq('status', 'pending').eq('shipping_status', 'pending_shipment')
          .is('tracking_number', null).is('label_transaction_id', null).is('label_url', null).is('label_purchased_at', null)
          .is('label_purchase_started_at', null).is('envelope_mailed_at', null).is('shipped_at', null);
        // Only the address that was read may be replaced: a second change made meanwhile is never overwritten.
        for (const k of ['ship_address', 'ship_city', 'ship_state', 'ship_zip'] as const) q = read[k] == null ? q.is(k, null) : q.eq(k, read[k]);
        const saved = await q.select('id').maybeSingle();
        return saved.error ? 'error' : saved.data ? 'saved' : 'changed';
      },
      mark: async (orderId, at) => {
        const { data: row, error } = await db.from('shipment_events').insert({ order_id: orderId, shipping_status: 'pending_shipment', source: 'buyer_address_correction', message: 'Buyer corrected the delivery address before label purchase; carrier validated.', raw: { validated_at: at } }).select('id').maybeSingle();
        return error || !row ? null : String(row.id);
      },
      settleMark: async (markId, saved) => {
        const { error } = saved
          ? await db.from('shipment_events').update({ created_at: new Date().toISOString() }).eq('id', markId)
          : await db.from('shipment_events').delete().eq('id', markId);
        if (error) console.error('[order-address-correction] history mark not settled', { markId, saved });
      },
    }, context.userId, data).catch(() => ({ ok: false as const, code: 'save_failed' as const, message: 'The address could not be saved. No change was made.' }));
    if (!result.ok) {
      // The reason only, never the address: lets a refused correction be traced afterwards.
      console.warn('[order-address-correction] refused', { orderId: data.orderId, code: result.code });
      throw new Error(result.message);
    }
    return { ok: true, validatedAt: result.validatedAt, unchanged: result.unchanged };
  });
