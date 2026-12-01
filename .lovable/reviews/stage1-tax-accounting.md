# Stage 1 — Tax accounting protection: database change for your approval

Nothing below has been applied to the shared database. It was run only on a throwaway database.

## What it does

- Sales tax entries stay in the ledger exactly as they are, but stop counting as platform earnings.
- The withdrawable platform balance and the withdrawal limit no longer include sales tax.
- The revenue trend no longer includes sales tax.
- Adds an owner-only report of tax held, with Marketplace, Live, PB Store and PB Bazaar on separate lines. PB Bazaar is read from its own test-mode orders and never enters platform earnings.

## Affected tables

**None.** No table, column, row, access rule or existing permission changes. No seller balance, order or payout record is touched.

| Item | Change |
| --- | --- |
| `compute_platform_available()` | Replaced: same result columns, tax entries excluded |
| `admin_revenue_by_period()` | Replaced: same result columns, tax entries excluded |
| `platform_revenue_kind_is_tax()` | New helper (one shared definition of "this entry is sales tax") |
| `admin_sales_tax_summary()` | New owner-only tax report; signed-out visitors cannot call it |
| `request_platform_payout()` | Not edited; it already reads `compute_platform_available()`, so the limit follows |

## Historical reconciliation (read-only, shared database, Dec 1 2026)

| Check | Result |
| --- | --- |
| Ledger entries of any kind | 0 |
| Sales tax entries in the ledger | 0 |
| Marketplace/Live orders | 7, with $0.00 tax recorded in total |
| Platform payouts ever requested | 0 — no past withdrawal could have included tax |
| Open financial integrity alerts | 0 |
| PB Bazaar test-mode orders | 3 paid, $2.14 tax, test money only, not in the platform ledger |

There are no historical tax entries to correct, so nothing is changed or removed.

## Rollback plan

Run `release-candidates/tax-accounting-separation/rollback.sql` as a new migration. It restores the two calculations to today's exact text and removes the two added functions. It touches no rows. The throwaway run confirmed the restored functions behave exactly as today and the ledger checksum is unchanged (checks 28–29). The app keeps working either way: without the tax report it falls back to leaving tax out on the page itself.

## Test results (throwaway database, 39 of 39 passed)

The four functions installed for the test have the same fingerprint as the shared database (`compute_platform_available a74f5b2d…`, `admin_revenue_by_period 41e1019e…`, `request_platform_payout d5820620…`, `_assert_owner 82c8787e…`). Removing the tax filter from the migration makes the run fail at check 1, so the checks do detect the problem.

```text
== live definitions installed (md5 to compare with the shared database) ==
_assert_owner 82c8787ea84da6e84b1ace0bb7e2d766
admin_revenue_by_period 41e1019e59f2a22a793906da7568b559
compute_platform_available a74f5b2d99e95f2413b40ed6a08a2e04
request_platform_payout d58206209653e5cfa6a576a6917ee2d7
== BEFORE the change ==
PASS: BEFORE: earnings wrongly include held tax (2310 = 1300 earnings + 1010 tax)
PASS: BEFORE: trend wrongly includes tax
== apply migration ==
== AFTER the change ==
PASS: 1 earnings exclude tax (1300)
PASS: 2 withdrawable excludes tax (1300)
PASS: 3 earnings + tax held = untouched ledger total (1300 + 1010 = 2310)
PASS: 4 refund/dispute losses still reduce earnings
PASS: 5 trend: November gross 1500, losses -200, net 1300
PASS: 6 trend: a tax-only month shows no revenue
PASS: 7 withdrawing 1 cent more than earnings is refused (tax cannot be withdrawn)
PASS: 8 Marketplace tax: collected 800, refunded 0, held 800
PASS: 9 Live tax: collected 300, refunded 300, held 0
PASS: 10 PB Store tax kept on its own line (150)
PASS: 11 tax entry without an order is reported, not hidden (60)
PASS: 12 PB Bazaar: test-mode line from its own orders only (214, 2 paid; canceled/unpaid ignored)
PASS: 13 PB Bazaar tax never enters platform earnings or the withdrawable balance
PASS: 14 period filter: nothing collected for Marketplace after Nov 15, all-time held still 800
PASS: 15 period filter: Live refund inside the window shows as -300 for that window
PASS: 16 an admin (not owner) cannot read the tax report
PASS: 17 an admin cannot read the withdrawable balance
PASS: 18 a signed-in member with no role cannot read the tax report
PASS: 19 a signed-out visitor cannot call the tax report at all
PASS: 20 a signed-out visitor cannot call the tax helper
PASS: 21 withdrawing exactly the earnings is allowed
PASS: 22 after that, nothing is withdrawable while 1010 tax is still held
PASS: 23 any further withdrawal is refused
PASS: 24 new tax collected (5,000.00) does not create withdrawable money
PASS: 25 a large tax refund does not reduce earnings or go negative
PASS: 26 migration changed no ledger row (same count and checksum)
PASS: 27 no payout row was created or changed by the migration
== rollback ==
PASS: BEFORE: earnings wrongly include held tax (2310 = 1300 earnings + 1010 tax)
PASS: BEFORE: trend wrongly includes tax
PASS: 28 rollback removed the added functions
PASS: 29 rollback changed no ledger row
== apply again (repeatable) ==
checks re-passed after re-apply: 25
PASS: 30 re-applied twice, ledger still identical
== separate candidate: ledger write lockdown ==
PASS: L0 TODAY a signed-out visitor can add a fake earnings entry
PASS: L1 after lockdown a signed-out visitor is refused
PASS: L2 after lockdown a signed-in member or admin is refused
PASS: L3 the server can still record entries, and a repeated event is not recorded twice
PASS: L4 ledger unchanged by these checks
ALL CHECKS PASSED
```

Checks L0–L4 belong to a second, separate change that is **not** in this migration (see the second question).

## Exact migration

```sql
-- Stage 1 — tax accounting protection.
-- Sales tax is money held for tax authorities. It is never platform earnings and never withdrawable.
-- Functions only: no table, column, row, policy or existing grant is changed. Ledger rows stay exactly as they are.

-- One shared definition of "this ledger entry is sales tax", used by every earnings calculation below.
CREATE OR REPLACE FUNCTION public.platform_revenue_kind_is_tax(_kind public.platform_revenue_kind)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT _kind::text IN ('sales_tax_collected', 'sales_tax_refund')
$$;
REVOKE ALL ON FUNCTION public.platform_revenue_kind_is_tax(public.platform_revenue_kind) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_revenue_kind_is_tax(public.platform_revenue_kind) TO authenticated, service_role;

-- Withdrawable platform balance: same result columns as before, sales tax entries no longer counted.
-- request_platform_payout() reads this function, so the withdrawal limit follows automatically.
CREATE OR REPLACE FUNCTION public.compute_platform_available()
 RETURNS TABLE(net_earnings_cents bigint, payouts_pending_cents bigint, payouts_completed_cents bigint, available_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _net bigint;
  _pending bigint;
  _done bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net
    FROM platform_revenue
    WHERE NOT public.platform_revenue_kind_is_tax(kind);
  SELECT COALESCE(SUM(amount_cents), 0) INTO _pending
    FROM platform_payouts WHERE status IN ('requested','processing');
  SELECT COALESCE(SUM(amount_cents), 0) INTO _done
    FROM platform_payouts WHERE status = 'completed';

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

-- Revenue trend: same result columns as before, sales tax entries no longer counted.
CREATE OR REPLACE FUNCTION public.admin_revenue_by_period(_bucket text, _since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(bucket_start timestamp with time zone, gross_cents bigint, losses_cents bigint, net_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  IF _bucket NOT IN ('day','week','month','year') THEN
    RAISE EXCEPTION 'invalid bucket';
  END IF;
  RETURN QUERY
    SELECT date_trunc(_bucket, pr.created_at),
           COALESCE(SUM(CASE WHEN pr.amount_cents >= 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(CASE WHEN pr.amount_cents < 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(pr.amount_cents),0)::bigint
    FROM public.platform_revenue pr
    WHERE (_since IS NULL OR pr.created_at >= _since)
      AND (_until IS NULL OR pr.created_at < _until)
      AND NOT public.platform_revenue_kind_is_tax(pr.kind)
    GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

-- New owner-only report: sales tax held, per division, kept apart from earnings.
-- Marketplace / Live / PB Store come from the platform ledger; PB Bazaar comes from its own order
-- tables (test mode only) and never enters the platform ledger or the withdrawable balance.
CREATE OR REPLACE FUNCTION public.admin_sales_tax_summary(_since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(division text, environment text, collected_cents bigint, refunded_cents bigint, held_cents bigint, entry_count bigint, all_time_held_cents bigint)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY
    WITH led AS (
      SELECT CASE
               WHEN o.id IS NULL THEN 'unassigned'
               WHEN o.stream_id IS NOT NULL THEN 'live'
               WHEN l.channel = 'pb_store' THEN 'pb_store'
               WHEN l.channel = 'bazaar' THEN 'pb_bazaar'
               ELSE 'marketplace'
             END AS d,
             pr.kind::text AS k,
             pr.amount_cents AS c,
             ((_since IS NULL OR pr.created_at >= _since) AND (_until IS NULL OR pr.created_at < _until)) AS in_period
      FROM public.platform_revenue pr
      LEFT JOIN public.orders o ON o.id = pr.order_id
      LEFT JOIN public.listings l ON l.id = o.listing_id
      WHERE public.platform_revenue_kind_is_tax(pr.kind)
    )
    SELECT led.d, 'production'::text,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_collected'), 0)::bigint,
           COALESCE(-SUM(led.c) FILTER (WHERE led.in_period AND led.k = 'sales_tax_refund'), 0)::bigint,
           COALESCE(SUM(led.c) FILTER (WHERE led.in_period), 0)::bigint,
           COUNT(*) FILTER (WHERE led.in_period)::bigint,
           COALESCE(SUM(led.c), 0)::bigint
    FROM led
    GROUP BY led.d
    UNION ALL
    SELECT 'pb_bazaar'::text, b.environment,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           0::bigint,
           COALESCE(SUM(b.tax_cents) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until)), 0)::bigint,
           COUNT(*) FILTER (WHERE (_since IS NULL OR b.paid_at >= _since) AND (_until IS NULL OR b.paid_at < _until))::bigint,
           COALESCE(SUM(b.tax_cents), 0)::bigint
    FROM public.bazaar_orders b
    WHERE b.paid_at IS NOT NULL
      AND b.tax_cents > 0
      AND b.status NOT IN ('pending_payment', 'canceled', 'payment_failed', 'expired')
    GROUP BY b.environment
    ORDER BY 1, 2;
END;
$function$;
REVOKE ALL ON FUNCTION public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone) TO authenticated, service_role;
```

## Exact rollback

```sql
-- Rollback for Stage 1 tax accounting protection.
-- Puts the two changed calculations back exactly as they were and removes the two added functions.
-- No table or row is touched in either direction.

CREATE OR REPLACE FUNCTION public.compute_platform_available()
 RETURNS TABLE(net_earnings_cents bigint, payouts_pending_cents bigint, payouts_completed_cents bigint, available_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _net bigint;
  _pending bigint;
  _done bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net FROM platform_revenue;
  SELECT COALESCE(SUM(amount_cents), 0) INTO _pending
    FROM platform_payouts WHERE status IN ('requested','processing');
  SELECT COALESCE(SUM(amount_cents), 0) INTO _done
    FROM platform_payouts WHERE status = 'completed';

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revenue_by_period(_bucket text, _since timestamp with time zone DEFAULT NULL::timestamp with time zone, _until timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(bucket_start timestamp with time zone, gross_cents bigint, losses_cents bigint, net_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM public._assert_owner();
  IF _bucket NOT IN ('day','week','month','year') THEN
    RAISE EXCEPTION 'invalid bucket';
  END IF;
  RETURN QUERY
    SELECT date_trunc(_bucket, pr.created_at),
           COALESCE(SUM(CASE WHEN pr.amount_cents >= 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(CASE WHEN pr.amount_cents < 0 THEN pr.amount_cents ELSE 0 END),0)::bigint,
           COALESCE(SUM(pr.amount_cents),0)::bigint
    FROM public.platform_revenue pr
    WHERE (_since IS NULL OR pr.created_at >= _since)
      AND (_until IS NULL OR pr.created_at < _until)
    GROUP BY 1 ORDER BY 1 ASC;
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_sales_tax_summary(timestamp with time zone, timestamp with time zone);
DROP FUNCTION IF EXISTS public.platform_revenue_kind_is_tax(public.platform_revenue_kind);
```
