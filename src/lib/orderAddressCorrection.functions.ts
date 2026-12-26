import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { addressCorrectionProblem } from './orderAddressCorrection';
import { validateEasyPostAddress } from './easypost.server';

const Input = z.object({
  orderId: z.string().uuid(), name: z.string().trim().min(1).max(120), street: z.string().trim().min(1).max(200),
  city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(60), zip: z.string().trim().min(1).max(20), country: z.string().trim().length(2),
}).strict();

export const correctOrderDeliveryAddress = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => Input.parse(input))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
    const { data: order, error } = await supabaseAdmin.from('orders').select('id,buyer_id,payment_status,status,tracking_number,label_transaction_id,label_url,label_purchased_at,label_purchase_started_at,envelope_mailed_at,shipped_at,ship_state,ship_country').eq('id', data.orderId).maybeSingle();
    if (error || !order) throw new Error('Order not found.');
    const problem = addressCorrectionProblem(order, context.userId, data.state, data.country);
    if (problem) throw new Error(problem);
    const checked = await validateEasyPostAddress({ name: data.name, street1: data.street, city: data.city, state: data.state, zip: data.zip, country: data.country.toUpperCase() }) as any;
    if (!checked) throw new Error('The carrier could not validate this address right now. No change was saved.');
    if (checked.validation_results?.is_valid === false) throw new Error('The carrier could not verify this address. Check the street, city and ZIP.');
    const updatedAt = new Date().toISOString();
    const saved = await supabaseAdmin.from('orders').update({ ship_name: data.name, ship_address: data.street, ship_city: data.city, ship_state: data.state.toUpperCase(), ship_zip: data.zip, ship_country: data.country.toUpperCase(), ship_address_validated_at: updatedAt }).eq('id', data.orderId).eq('buyer_id', context.userId).is('tracking_number', null).is('label_transaction_id', null).is('label_purchase_started_at', null).is('envelope_mailed_at', null).select('id').maybeSingle();
    if (saved.error || !saved.data) throw new Error('The address could not be saved. No change was made.');
    const event = await supabaseAdmin.from('shipment_events').insert({ order_id: data.orderId, shipping_status: 'pending_shipment', source: 'buyer_address_correction', message: 'Buyer corrected the delivery address before label purchase; carrier validated.', raw: { validated_at: updatedAt } } as any);
    if (event.error) throw new Error('The address was saved, but its history needs reconciliation.');
    return { ok: true, validatedAt: updatedAt };
  });
