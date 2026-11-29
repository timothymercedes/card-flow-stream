#!/usr/bin/env bash
# Rebuilds 0068 deterministically: header + V5 verbatim + V7 verbatim (minus top-level BEGIN;/COMMIT;) + Part C.
set -euo pipefail
cd "$(dirname "$0")"
{
cat <<'H'
-- ============================================================================
-- Migration: 0068_dispute_v7_upgrade_and_security.sql  (FRESH-SCHEMA ADAPTATION)
-- Upgrades the ACTUAL Main schema (public.disputes only, no V5 child tables)
-- to the V7 dispute architecture. NOT byte-identical to the tested V7 artifact.
--   Part A: ../v5_actual.sql verbatim
--           (sha256 7ccae96203ac049ff815ad3e6bb5cab5786b9352cbfa286d36c309a655b27949)
--   Part B: ../0066_dispute_v7_upgrade_and_security.sql verbatim except its
--           top-level "BEGIN;" and "COMMIT;" lines (runner owns the transaction)
--           (sha256 cefa079c7ac69b84985e929cdcea6fffa8f351bd41991136de9821c7aad0a855)
--   Part C: part_c_app_compat.sql (new): existing-app compatibility RPCs and the
--           pre-existing track_dispute_audit enum-cast fix.
-- All parts run in ONE transaction.
-- ============================================================================

-- ===== Part A: V5 baseline (verbatim) =====
H
cat ../v5_actual.sql
printf '\n-- ===== Part B: V7 upgrade (verbatim minus top-level BEGIN;/COMMIT;) =====\n'
sed '7{/^BEGIN;$/d};${/^COMMIT;$/d}' ../0066_dispute_v7_upgrade_and_security.sql
cat part_c_app_compat.sql
} > 0068_dispute_v7_upgrade_and_security.sql
