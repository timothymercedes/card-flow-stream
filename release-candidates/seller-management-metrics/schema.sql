-- Caller-RLS-scoped aggregate; no private data or other sellers' statistics can be read.
create or replace function public.seller_management_metrics() returns jsonb
language sql stable security invoker set search_path = '' as $$
with own_orders as (select status,payment_status,paid_at,shipped_at,shipping_due_at from public.orders where seller_id=(select auth.uid())),
closed as (select * from own_orders where (paid_at is not null or payment_status in ('paid','refunded')) and (status in ('delivered','completed','cancelled','canceled') or payment_status='refunded')),
r as (select avg(nullif(rating,0)) as rating, avg(nullif(communication_rating,0)) as communication from public.seller_reviews where seller_id=(select auth.uid()))
select jsonb_build_object('rating',(select rating from r),'communication',(select communication from r),
'completion',(select 100.0*count(*) filter(where status in ('delivered','completed') and payment_status='paid')/nullif(count(*),0) from closed),
'cancellation',(select 100.0*count(*) filter(where status in ('cancelled','canceled'))/nullif(count(*),0) from closed),
'onTime',(select 100.0*count(*) filter(where shipped_at <= shipping_due_at)/nullif(count(*),0) from own_orders where shipped_at is not null and shipping_due_at is not null))
$$;
revoke all on function public.seller_management_metrics() from public,anon;
grant execute on function public.seller_management_metrics() to authenticated;
