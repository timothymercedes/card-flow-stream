#!/usr/bin/env python3
"""Stops the bundle when a staged file holds a credential, a real address or a record of a person. Usage: scan.py <folder>"""
import os, re, sys
root = sys.argv[1]; hits = []
FORBIDDEN_FILES = re.compile(r"(^|/)(\.env(\..*)?|.*\.pem|.*\.p12|.*\.jks|.*\.keystore|google-services\.json|GoogleService-Info\.plist|.*\.sqlite3?|.*\.dump|.*\.csv)$")
ALLOWED_FILES = {".env.example"}
SECRET = [("payment secret key", r"\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{20,}"), ("live browser payment key", r"\bpk_live_[A-Za-z0-9]{40,}"), ("test browser payment key", r"\bpk_test_[A-Za-z0-9]{40,}"),
          ("notice signing secret", r"\bwhsec_[A-Za-z0-9]{20,}"), ("carrier key", r"\bshippo_(?:live|test)_[a-f0-9]{20,}"), ("private key", r"-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/]{40,}"),
          ("backend access token", r"\beyJhbGciOi[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{20,}"), ("Google key", r"\bAIza[0-9A-Za-z_-]{35}\b"), ("email service key", r"\bre_[A-Za-z0-9]{8,}_[A-Za-z0-9]{20,}"),
          ("payment record id", r"\b(?:cus|pi|ch|po|tr|py|pm|seti|cs_live|cs_test|evt|in|sub)_[A-Za-z0-9]{20,}\b")]
# Names of real accounts are kept out of this file: they are read from the draft-only list beside it.
PEOPLE = re.compile("|".join(l.strip() for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "real-names.txt")) if l.strip() and not l.startswith("#")), re.I)
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}")
SAFE_EMAIL = re.compile(r"(@|\.)(example\.(com|org|net)|pullbidlive\.(com|app|tour)|invalid|test|localhost)$|@(2x|3x)\.|@(tanstack|radix-ui|types|supabase|capacitor|stripe|lovable\.dev|react-email|hookform|dnd-kit|tailwindcss|vitejs|eslint|typescript-eslint|capacitor-community|capgo|codetrix-studio|floating-ui|emoji-mart|mediapipe|sentry|cloudflare|babel|esbuild|rollup|swc|img|jridgewell|noble|aparajita|capawesome|revenuecat|elevenlabs|giphy|shopify|vercel|oxc-project|oxlint|napi-rs|emnapi|tybys|parcel|standard-schema|fontsource|fontsource-variable|date-fns|testing-library|playwright|vitest|humanfs|humanwhocodes|nodelib|pkgjs|isaacs|ungap|alloc|ampproject|bcoe|colors|discoveryjs|inquirer|ionic|istanbuljs|js-sdsl|kurkle|mapbox|one-ini|pkgr|polka|popperjs|remix-run|selderee|sindresorhus|socket\.io|szmarczak|tootallnate|trapezedev|turf|xmldom|zxing|prettier|trivago|leichtgewicht|mjackson|oozcitak|ffmpeg|hapi|sideway|gar|npmcli|tokenizer|borewit|use-gesture|react-spring|react-three|panva|peculiar|levischuck|simplewebauthn|web3-storage|msgpack|protobufjs|grpc|google-cloud|firebase|opentelemetry|nolyfill|mswjs|open-draft|bundled-es-modules|ai-sdk|uidotdev|number-flow|internationalized|react-aria|react-stately|swc-node|unrs|rtsao|next|nicolo-ribaudo|csstools|asamuzakjp|bramus|keyv|eslint-community|pkgr|quansync|antfu|jsdevtools|apidevtools|scarf|microsoft|rushstack|ark|zag-js|tabler|headlessui|heroicons|lottiefiles|dotlottie|livekit|bufbuild|daily-co|mux|videojs|hls|ffprobe-installer|ffmpeg-installer|lovable|v[0-9])")
# Made-up addresses used as placeholders and in tests of address handling.
MADE_UP = {"you@email.com", "a@b.com", "john@gmail.com", "jo.hn+promo@googlemail.com", "evil.com@proj.supabase.co", "onboarding@resend.dev", "pw@copy.lovable.app"}
for d, dirs, files in os.walk(root):
    for f in files:
        p = os.path.join(d, f); rel = os.path.relpath(p, root)
        if FORBIDDEN_FILES.search(rel) and f not in ALLOWED_FILES: hits.append((rel, "file kind not allowed")); continue
        if f in ("bun.lockb",) or re.search(r"\.(png|jpe?g|webp|gif|ico|woff2?|ttf|mp4|webm|mp3|wav|avif|pdf)$", f, re.I): continue
        try: text = open(p, encoding="utf-8").read()
        except UnicodeDecodeError: hits.append((rel, "unreadable file")); continue
        for name, rx in SECRET:
            m = re.search(rx, text)
            if m: hits.append((rel, f"{name}: {m.group(0)[:10]}..."))
        m = PEOPLE.search(text)
        if m: hits.append((rel, f"name of a real person or account: {m.group(0)}"))
        if f == "package-lock.json": continue
        for e in set(EMAIL.findall(text)):
            if e.lower() in MADE_UP: continue
            if not SAFE_EMAIL.search(e.lower()) and not re.search(r"\.(png|jpe?g|svg|webp|gif|css|js|ts|tsx)$", e): hits.append((rel, f"email address: {e}"))
for rel, why in hits: print(f"HIT  {rel}: {why}")
print(f"scan: {len(hits)} hit(s) in {root}")
sys.exit(1 if hits else 0)
