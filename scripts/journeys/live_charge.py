#!/usr/bin/env python3
"""Between live.py phase1 and phase2: another member tries to charge the win (refused), then the winner's saved card is charged twice."""
import json, subprocess, os
D = "/tmp/browser/livej"; fx = json.load(open(f"{D}/fx.json")); here = os.path.dirname(__file__)
def run(user, calls):
    subprocess.run(["lovable", "auth-session", "--user", user, "--json"], capture_output=True, check=True)
    r = subprocess.run(["python3", f"{here}/call.py", json.dumps(calls)], capture_output=True, text=True)
    line = [l for l in r.stdout.splitlines() if l.startswith("RESULT ")]
    if not line: raise SystemExit(r.stdout[-800:] + r.stderr[-800:])
    return json.loads(line[0][7:])
c = ["auctionCharge.functions.ts", "chargeAuctionWinner", {"orderId": fx["order"]}]
other = run(fx["rival"], [c]); mine = run(fx["buyer"], [c, c])
json.dump(mine + other, open(f"{D}/charge.json", "w"))
