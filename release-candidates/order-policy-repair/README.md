# Order-policy repair — NOT release-ready

Prepared only. No migration has been applied to the shared database.

The proposed change replaces two self-reading UPDATE checks with direct buyer/seller identity checks. It preserves all existing table and column grants, read policies, OLD/NEW update guards, financial and identity protection, carrier-delivery protection and payout protection. No data, financial setting or provider call changes.

The eight saved function bodies were read from live on Dec 29 2026; live-hashes.txt verifies their exact copies. The table uses the earlier structure-only snapshot plus the later order columns. The harness runs the actual existing update protections as a signed-in caller through authenticator, not as the database owner. Auth/role fixtures are local stand-ins. This is a focused database rehearsal, not a full checkout/carrier/payout end-to-end test.

Current evidence: the actual live REST service returns 42P17 (infinite recursion on orders) for PATCH against a nonexistent all-zero order id, with no row changed. The focused local harness on PostgreSQL 18.7 and 17.12 does NOT reproduce this error with the baseline policies. It passes 22 after-change cases plus baseline/rollback saves and the unchanged-function hashes. This proves protection preservation in that harness, NOT that the production root cause is fixed. Do not apply until the REST/SQL discrepancy is understood and a faithful rehearsal reproduces and removes the error. Production release is not authorized until that evidence and an independent review pass. rollback.sql restores the original policies and no records; it also restores the reported defect and therefore is emergency recovery only.

The prepared security-findings-dec29 package changes no orders policies/functions, and flex-host-verification changes only live-stream hosting. Both existing rehearsals were rerun successfully (64 security checks plus race/rollback; 12 Flex checks plus rollback). No object replaced by the policy repair overlaps either apply.sql. This is a scope comparison and separate rehearsal, not a combined full-database acceptance test.
