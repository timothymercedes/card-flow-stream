#!/bin/bash
cd /dev-server
# Sealed copy: loopback data only, made-up keys, every outside connection refused and logged. Never give it a real key.
mkdir -p /tmp/verify && cp scripts/isolated-verification/egress-guard.cjs /tmp/verify/egress-guard.cjs
exec env -i PATH="$PATH" HOME=/root NODE_ENV=development \
  NODE_OPTIONS="--require /tmp/verify/egress-guard.cjs" \
  SUPABASE_URL=http://127.0.0.1:8001 VITE_SUPABASE_URL=http://127.0.0.1:8001 \
  SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY" VITE_SUPABASE_PUBLISHABLE_KEY="$SUPABASE_PUBLISHABLE_KEY" \
  SUPABASE_ANON_KEY="$SUPABASE_PUBLISHABLE_KEY" SUPABASE_SERVICE_ROLE_KEY="$SUPABASE_SERVICE_ROLE_KEY" \
  SUPABASE_PROJECT_ID=isolated VITE_SUPABASE_PROJECT_ID=isolated \
  CRON_SECRET=isolated-cron-secret LOVABLE_CRON_SECRET=isolated-cron-secret \
  PAYMENTS_SANDBOX_WEBHOOK_SECRET=whsec_isolated_fixture_only VITE_BETA_MODE=false \
  ISO_STANDIN_URL=http://127.0.0.1:8099 EASYPOST_TEST_API_KEY=EZTKisolatedmadeupnotakey EASYPOST_WEBHOOK_SECRET=isolated-carrier-secret \
  STRIPE_TEST_SECRET_KEY=sk_test_isolatedMadeUpNotAKey STRIPE_TEST_PLATFORM_WEBHOOK_SECRET=whsec_isolatedplatformmadeup STRIPE_TEST_WEBHOOK_SECRET=whsec_isolatedconnectedmadeup \
  node node_modules/vite/bin/vite.js dev --port 8090 --strictPort --host 127.0.0.1
