#!/usr/bin/env python3
"""Following Stores (community enhancement, reported apart from launch readiness). Real signed-in members against the
draft's data: first publication, cooldown and duplicates, grouped new items, price drops, follower / non-follower /
blocked views, unread marker, alert choices and layout ratings. Draft data only; no outside message is sent."""
import sys, os, uuid, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from marketplace import PHOTOS
def item(seller, title, price):
    return must(*seller.rest("POST", "listings", {"seller_id": seller.id, "title": title, "category": "pokemon", "image_url": PHOTOS[0], "back_image_url": PHOTOS[1], "product_details": {"photos": PHOTOS}, "shipping_price": 0, "price": price, "listing_type": "buy_now"}))[0]
def events(seller, kind=None): return svc("GET", f"/rest/v1/store_events?seller_id=eq.{seller.id}" + (f"&kind=eq.{kind}" if kind else "") + "&select=*&order=created_at")[1]
def look(seller): return svc("GET", f"/rest/v1/store_appearance?seller_id=eq.{seller.id}&select=design_version,published_at,last_announced_at,announce_next")[1]
def feed(m, f="all"):
    s, b = m.rpc("following_stores_feed", {"_filter": f, "_limit": 60}); assert s == 200, b; return b
def kinds(m, f="all"): return sorted(c["kind"] for c in feed(m, f)["cards"])
def notices(m, link): return svc("GET", f"/rest/v1/notifications?user_id=eq.{m.id}&link=eq.{link}&select=type,body")[1]
def main():
    run = uuid.uuid4().hex[:8]
    seller = Member("fss", run, {**SELLER, "shop_name": f"Card Corner {run}", "store_logo_url": "https://images.example/logo.png", "banner_url": "https://images.example/banner.jpg"})
    other = Member("fso", run, {**SELLER, "shop_name": f"Other Shop {run}"})
    fan = Member("fsf", run); stranger = Member("fsn", run); blocked = Member("fsb", run)
    for m in (fan, blocked): must(*m.rest("POST", "follows", {"follower_id": m.id, "followee_id": seller.id}))
    must(*seller.rest("POST", "user_blocks", {"blocker_id": seller.id, "blocked_id": blocked.id}))
    must(*fan.rpc("following_stores_mark_seen", {}))
    uname = svc("GET", f"/rest/v1/profiles?id=eq.{seller.id}&select=username")[1][0]["username"]

    # --- Store design: a fresh approved seller with no appearance record ---
    check("a fresh approved seller has no store design record yet", look(seller) == [], look(seller))
    s, b = seller.rpc("store_appearance_save", {"_draft": {"look": {"template": "midnight"}}})
    check("saving a private draft works for a seller with no record, and creates no activity", s == 200 and events(seller) == [] and look(seller)[0]["design_version"] == 0, (s, b, look(seller)))
    s, b = seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "midnight"}})
    ev = events(seller, "store_update"); posts = svc("GET", f"/rest/v1/posts?user_id=eq.{seller.id}&activity_kind=eq.store_design&select=caption,activity_href,image_url,visibility")[1]
    check("the first publication succeeds and creates exactly one store activity (version 1, marked first)", s == 200 and len(ev) == 1 and ev[0]["first_publication"] and ev[0]["design_version"] == 1 and look(seller)[0]["design_version"] == 1, (s, b, ev))
    check("its Community post carries the real store name and handle, the banner, and opens the store", len(posts) == 1 and f"Card Corner {run}" in posts[0]["caption"] and "@" + uname in posts[0]["caption"] and "rate the layout" in posts[0]["caption"] and posts[0]["activity_href"] == "/seller/" + uname and posts[0]["image_url"] == "https://images.example/banner.jpg", posts)
    seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "midnight"}})
    check("publishing the same design again changes nothing (no new version, no activity)", look(seller)[0]["design_version"] == 1 and len(events(seller)) == 1, look(seller))
    seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "emerald"}})
    check("a redesign without the announce choice gets a new version and no announcement", look(seller)[0]["design_version"] == 2 and len(events(seller)) == 1, look(seller))
    seller.rpc("store_appearance_announce_next", {"_on": True}); seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "royal"}})
    check("an announced redesign inside 24 hours of the last announcement is not announced, and the choice is used up", look(seller)[0]["design_version"] == 3 and len(events(seller)) == 1 and look(seller)[0]["announce_next"] is False, look(seller))
    must(*svc("PATCH", f"/rest/v1/store_appearance?seller_id=eq.{seller.id}", {"last_announced_at": "2026-12-10T00:00:00Z"}))
    seller.rpc("store_appearance_announce_next", {"_on": True}); seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "clean"}})
    ev = events(seller, "store_update")
    check("after 24 hours an announced redesign creates one more activity (not marked first)", len(ev) == 2 and ev[1]["first_publication"] is False and ev[1]["design_version"] == 4, ev)
    seller.rpc("store_appearance_save", {"_draft": {"look": {"template": "bold"}}}); seller.rpc("store_appearance_save", {"_draft": {"look": {"template": "gold"}}})
    check("autosaved drafts after publication never create activity or a new version", len(events(seller)) == 2 and look(seller)[0]["design_version"] == 4, look(seller))
    s, b = stranger.rpc("store_appearance_announce_next", {"_on": True}); s2, b2 = stranger.rest("PATCH", f"store_appearance?seller_id=eq.{seller.id}", {"announce_next": True})
    check("another member cannot switch on an announcement for this store", look(seller)[0]["announce_next"] is False and (s2 >= 400 or b2 == []), (s, b, s2, b2))

    # --- Products: a batch, a price drop, routine changes ---
    batch = [item(seller, f"Batch card {i} {run}", 20 + i) for i in range(3)]; stray = item(other, f"Unfollowed card {run}", 9)
    cards = feed(fan)["cards"]; arr = [c for c in cards if c["kind"] == "new_arrivals"]
    check("three products listed together appear to a follower as ONE new-arrivals card with real titles, photos and prices", len(arr) == 1 and arr[0]["item_count"] == 3 and len(arr[0]["items"]) == 3 and all(i["image"].startswith("https://") and i["price"] in (20, 21, 22) for i in arr[0]["items"]) and arr[0]["href"] == "/seller/" + uname, arr)
    check("nothing from a store the member does not follow appears", all(c["seller_id"] == seller.id for c in cards) and stray["id"] not in json.dumps(cards), [c["seller_id"] for c in cards])
    must(*seller.rest("PATCH", f"listings?id=eq.{batch[0]['id']}", {"price": 15}))
    must(*seller.rest("PATCH", f"listings?id=eq.{batch[0]['id']}", {"price": 14}))
    must(*seller.rest("PATCH", f"listings?id=eq.{batch[1]['id']}", {"price": 20.9}))
    pd = events(seller, "price_drop"); drop = [c for c in feed(fan, "price_drops")["cards"]]
    check("a 25% price cut creates one price-drop activity; a second cut the same day and a tiny 0.5% change create none", len(pd) == 1 and float(pd[0]["old_price"]) == 20 and pd[0]["source_id"] == batch[0]["id"], pd)
    check("the follower's price-drop card opens the exact listing and shows the old and current price", len(drop) == 1 and drop[0]["href"] == "/market/" + batch[0]["id"] and drop[0]["detail"] == {"old_price": 20, "new_price": 14}, drop)
    n = notices(fan, "/market/" + batch[0]["id"])
    check("the follower gets one in-app price-drop notice; the blocked follower gets none", len([x for x in n if "lowered a price" in x["body"]]) == 1 and not [x for x in notices(blocked, "/market/" + batch[0]["id"]) if "lowered a price" in x["body"]], n)

    # --- Who sees what ---
    check("the follower's All Activity holds the store update, the new items and the price drop", kinds(fan) == ["new_arrivals", "price_drop", "store_update", "store_update"], kinds(fan))
    check("each filter shows only its own kind", kinds(fan, "new_arrivals") == ["new_arrivals"] and kinds(fan, "store_updates") == ["store_update"] * 2 and kinds(fan, "live_shows") == [] and kinds(fan, "nonsense") == [], (kinds(fan, "new_arrivals"), kinds(fan, "store_updates"), kinds(fan, "live_shows")))
    check("a member who follows no store sees no store activity at all", feed(stranger) == {"seen_at": None, "stores": 0, "cards": []}, feed(stranger))
    fb = feed(blocked)
    check("a follower the store has blocked sees nothing from it, and it is not in their store list", fb["cards"] == [] and fb["stores"] == 0 and blocked.rpc("following_stores_list", {})[1] == [], fb)
    s, b = http("POST", URL + "/rest/v1/rpc/following_stores_feed", {}, {"apikey": ANON, "Authorization": "Bearer " + ANON})
    check("a signed-out visitor cannot read Following Stores", s >= 400 or b in (None, {}) or (isinstance(b, dict) and not b.get("cards")), (s, b))
    s, b = fan.rest("GET", "store_events?select=id"); s2, b2 = fan.rest("POST", "store_events", {"seller_id": seller.id, "kind": "price_drop", "dedupe_key": "x" + run}); s3, b3 = fan.rpc("following_stores_cards", {"_me": stranger.id})
    check("members cannot read or write the store activity record directly, nor read another member's cards", (s >= 400 or b == []) and s2 >= 400 and s3 >= 400, (s, b, s2, b2, s3, b3))
    must(*seller.rest("PATCH", f"listings?id=eq.{batch[2]['id']}", {"visibility": "private"}))
    arr = [c for c in feed(fan)["cards"] if c["kind"] == "new_arrivals"]
    check("a product made private leaves the follower's card at once", len(arr) == 1 and arr[0]["item_count"] == 2 and batch[2]["id"] not in json.dumps(arr), arr)

    # --- Unread marker ---
    u1 = fan.rpc("following_stores_unread", {})[1]; fan.rpc("following_stores_mark_seen", {}); u2 = fan.rpc("following_stores_unread", {})[1]
    item(seller, f"Later card {run}", 30); u3 = fan.rpc("following_stores_unread", {})[1]
    check("the unread marker counts new store activity, clears when the tab is opened and counts again for the next item", u1 >= 3 and u2 == 0 and u3 == 1, (u1, u2, u3))

    # --- Alert choices ---
    s, b = fan.rest("PATCH", f"follows?follower_id=eq.{fan.id}&followee_id=eq.{seller.id}", {"notify_price_drop": False})
    before = fan.rpc("following_stores_list", {})[1][0]["notify_price_drop"]
    s2, b2 = fan.rpc("set_follow_alert", {"_seller": seller.id, "_key": "notify_price_drop", "_on": False}); after = fan.rpc("following_stores_list", {})[1][0]
    check("the alert switch now really saves (the old direct change was silently lost)", before is True and b2 is True and after["notify_price_drop"] is False and after["notify_on_live"] is True, (s, b, before, b2, after))
    must(*seller.rest("PATCH", f"listings?id=eq.{batch[1]['id']}", {"price": 10}))
    check("with price-drop alerts off the follower gets no notice, and the card still appears in the tab", not [x for x in notices(fan, "/market/" + batch[1]["id"]) if "lowered a price" in x["body"]] and len(feed(fan, "price_drops")["cards"]) == 2, notices(fan, "/market/" + batch[1]["id"]))
    s, b = fan.rpc("set_follow_alert", {"_seller": seller.id, "_key": "follower_id", "_on": True}); s2, b2 = stranger.rpc("set_follow_alert", {"_seller": seller.id, "_key": "notify_on_live", "_on": False})
    check("only the six alert choices can be changed, and only on your own follow", s >= 400 and b2 is False, (s, b, s2, b2))

    # --- Layout rating ---
    r1 = fan.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 4}); r2 = fan.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 5})
    check("a member rates the layout 1–5; rating again replaces their one rating for this design", r1[1]["count"] == 1 and r1[1]["mine"] == 4 and r2[1]["count"] == 1 and r2[1]["average"] == 5 and r2[1]["mine"] == 5, (r1, r2))
    bad = [seller.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 5}), blocked.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 1}), fan.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 6}), fan.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 0}),
           http("POST", URL + "/rest/v1/rpc/rate_store_layout", {"_seller": seller.id, "_rating": 5}, {"apikey": ANON, "Authorization": "Bearer " + ANON}),
           fan.rest("POST", "store_layout_ratings", {"seller_id": seller.id, "design_version": 4, "rater_id": fan.id, "rating": 1})]
    check("self-rating, a blocked member, 0 or 6 stars, a signed-out visitor and a direct write are all refused", all(x[0] >= 400 for x in bad), [(x[0], str(x[1])[:60]) for x in bad])
    stranger.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 2}); pub = http("POST", URL + "/rest/v1/rpc/store_layout_rating", {"_seller": seller.id}, {"apikey": ANON, "Authorization": "Bearer " + ANON})[1]
    mine = stranger.rest("GET", "store_layout_ratings?select=rater_id,rating")[1]
    check("visitors see only the average and count; a member can read only their own rating", pub["count"] == 2 and pub["average"] == 3.5 and pub["mine"] is None and pub["can_rate"] is False and [x["rater_id"] for x in mine] == [stranger.id], (pub, mine))
    seller.rpc("store_appearance_save", {"_draft": None, "_published": {"template": "minimal"}}); v5 = fan.rpc("rate_store_layout", {"_seller": seller.id, "_rating": 3})[1]
    kept = svc("GET", f"/rest/v1/store_layout_ratings?seller_id=eq.{seller.id}&select=design_version,rating&order=design_version")[1]
    check("a new design version starts its own ratings; earlier ratings are kept", v5["version"] == 5 and v5["count"] == 1 and [k["design_version"] for k in kept] == [4, 4, 5], (v5, kept))
    reviews = svc("GET", f"/rest/v1/reviews?seller_id=eq.{seller.id}&select=id")
    check("layout ratings never touch seller transaction reviews", reviews[0] != 200 or reviews[1] == [], reviews)

    # --- Seller opt-out and unfollow ---
    must(*seller.rest("POST", "member_synced_state?on_conflict=user_id,kind", {"user_id": seller.id, "kind": "activity", "payload": {"communityActivity": {"enabled": False}}}))
    off = feed(fan)["cards"]; must(*svc("DELETE", f"/rest/v1/member_synced_state?user_id=eq.{seller.id}&kind=eq.activity")); on = feed(fan)["cards"]
    check("a seller who switches automatic activity off disappears from followers' cards at once, and returns when switched on", [c for c in off if c["kind"] in ("new_arrivals", "store_update")] == [] and len(on) >= 4, ([c["kind"] for c in off], len(on)))
    must(*fan.rest("DELETE", f"follows?follower_id=eq.{fan.id}&followee_id=eq.{seller.id}"))
    check("after unfollowing, the store's activity is gone from Following Stores", feed(fan)["cards"] == [] and feed(fan)["stores"] == 0, feed(fan))
    gen = stranger.rest("GET", f"posts?user_id=eq.{seller.id}&activity_kind=eq.store_design&select=id")[1]
    check("the store design post stays in the general Community Feed for everyone (two announcements, no duplicates)", len(gen) == 2, gen)
    done()
if __name__ == "__main__": main()
