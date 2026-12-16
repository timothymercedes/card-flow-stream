#!/usr/bin/env python3
"""Personal profile editing on a phone-sized touch screen, as real signed-in members who have NO personal profile record:
a 9 MB+ camera-sized photo is accepted and saved as the profile picture and as the cover, the picture chooser is on the
first screen, a Save button that cannot save says why, refused details are named above the Save button (also with the
keyboard up), the profile record is created on the first save, and everything is still there in a fresh session.
Draft backend only; test members only."""
import asyncio, os, sys, uuid, subprocess
sys.path.insert(0, os.path.dirname(__file__))
from common import *
from market_screen import through_gates, close_reward
from playwright.async_api import async_playwright, expect
from lovable_playwright_defaults import signed_in_context
D = "/tmp/browser/profilerepair"; BASE = "http://localhost:8080"; W, H = 402, 820
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
def q(path): return svc("GET", "/rest/v1/" + path)[1]
def big_photo(path, w, h):
    from PIL import Image
    Image.frombytes("RGB", (w, h), os.urandom(w * h * 3)).save(path, "JPEG", quality=85)
    return os.path.getsize(path)
async def open_as(p, member, height=H):
    subprocess.run(["lovable", "auth-session", "--user", member.id, "--json"], capture_output=True, check=True)
    br = await p.chromium.launch(headless=True)
    ctx = await signed_in_context(br, viewport={"width": W, "height": height}, has_touch=True, is_mobile=True, user_agent=UA); pg = await ctx.new_page()
    pg.on("pageerror", lambda e: print("      PAGE ERROR:", str(e)[:300]))
    return br, pg
async def inside(loc, height):
    b = await loc.bounding_box(); return bool(b) and b["y"] >= 0 and b["y"] + b["height"] <= height + 0.5
async def wait_db(read, tries=60):
    for _ in range(tries):
        v = read()
        if v: return v
        await asyncio.sleep(1)
    return None
async def to_profile(pg, name):
    edit = pg.get_by_role("button", name="Edit profile", exact=True)
    await pg.goto(f"{BASE}/@{name}", wait_until="domcontentloaded"); await through_gates(pg, edit); await close_reward(pg)
    await expect(edit).to_be_visible(timeout=30000); return edit

async def full_journey(p, run):
    name = f"Meek{run}"   # capital letters, like the affected member
    m = Member("pr", run, {**SELLER, "shop_name": f"finds {run}", "onboarding_completed": True}); must(*svc("PATCH", f"/rest/v1/profiles?id=eq.{m.id}", {"username": name}))
    must(*svc("POST", "/rest/v1/user_roles", {"user_id": m.id, "role": "admin"}))
    accept_agreements(m, seller=True)
    check("the member starts with no personal profile record", q(f"personal_social_identities?user_id=eq.{m.id}&select=user_id") == [])
    size = big_photo(f"{D}/camera.jpg", 5000, 3750); check("the test photo is camera-sized, above the old 5 MB limit", size > 5 * 1024 * 1024, size)
    br, pg = await open_as(p, m)
    try:
        edit = await to_profile(pg, name); dlg = pg.locator("[data-personal-dialog]")
        # --- profile picture
        await pg.get_by_role("button", name="Change profile picture").tap()
        save = dlg.get_by_role("button", name="Save profile picture"); await expect(save).to_be_visible()
        await expect(save).to_be_disabled()
        hint = dlg.get_by_text("Tap Upload or Camera above to choose your profile picture.")
        await expect(hint).to_be_visible(); await dlg.evaluate("el => Promise.all(el.getAnimations().map(a => a.finished))")   # the opening animation
        check("a Save button that cannot save yet says why, on screen", await inside(hint, H))
        up = dlg.locator("label.studio-upload").filter(has_text="Upload"); await expect(up).to_be_visible()
        check("Upload is on the first screen of the picture window", await inside(up, H), await up.bounding_box())
        await dlg.get_by_label("Upload Profile picture").set_input_files(f"{D}/camera.jpg")
        await expect(dlg.get_by_role("img", name="Profile picture crop preview")).to_be_visible(timeout=60000)
        check("a photo above 5 MB opens in the editor with no refusal", await dlg.get_by_role("alert").count() == 0, await dlg.get_by_role("alert").all_inner_texts())
        await expect(save).to_be_enabled(); check("Save is reachable without scrolling", await inside(save, H))
        await pg.screenshot(path=f"{D}/1_picture.png"); await save.tap(); await expect(dlg).to_be_hidden(timeout=30000)
        avatar = await wait_db(lambda: (q(f"profiles?id=eq.{m.id}&select=avatar_url") or [{}])[0].get("avatar_url"))
        check("the profile picture is saved on the account", bool(avatar), avatar)
        check("the picture is stored with the personal profile", len(q(f"personal_social_media?user_id=eq.{m.id}&slot=eq.avatar&select=id")) == 1)
        # --- cover photo
        await pg.get_by_role("button", name="Manage profile").tap(); await pg.get_by_role("menuitem", name="Cover Photo").tap()
        csave = dlg.get_by_role("button", name="Save cover photo"); await expect(csave).to_be_disabled()
        await expect(dlg.get_by_text("Tap Upload or Camera above to choose your cover photo.")).to_be_visible()
        await dlg.get_by_label("Upload Cover photo").set_input_files(f"{D}/camera.jpg")
        await expect(dlg.get_by_role("img", name="Cover photo crop preview")).to_be_visible(timeout=60000)
        await expect(csave).to_be_enabled(); await csave.tap(); await expect(dlg).to_be_hidden(timeout=30000)
        cover = await wait_db(lambda: q(f"personal_social_media?user_id=eq.{m.id}&slot=eq.cover0&select=id"))
        check("the cover photo is saved", bool(cover) and len(cover) == 1, cover)
        # --- details: prefilled, refusals named, record created on first save
        await edit.tap(); dn = dlg.get_by_label("Display name"); un = dlg.get_by_label("Username", exact=True); sv = dlg.get_by_role("button", name="Save profile", exact=True)
        check("the form opens filled in for a member without a record", await dn.input_value() == name and await un.input_value() == name.lower(), [await dn.input_value(), await un.input_value()])
        await dn.fill(""); await sv.tap(); alert = dlg.get_by_role("alert")
        await expect(alert).to_have_text("Enter a display name."); check("a refused save says why, on screen above the buttons", await inside(alert, H) and await inside(sv, H))
        await dn.fill("Meek Test"); await un.fill("Bad Name"); await sv.tap(); await expect(alert).to_contain_text("username needs 3 to 40")
        check("nothing was saved while the details were refused", q(f"personal_social_identities?user_id=eq.{m.id}&select=user_id") == [])
        await pg.set_viewport_size({"width": W, "height": 430})   # the height left when the keyboard is up
        await sv.tap(); await expect(alert).to_be_visible()
        check("with the keyboard up, Save and the reason are both still on screen", await inside(sv, 430) and await inside(alert, 430), [await sv.bounding_box(), await alert.bounding_box()])
        await pg.screenshot(path=f"{D}/2_keyboard.png"); await pg.set_viewport_size({"width": W, "height": H})
        await un.fill(name.lower()); await dlg.get_by_label("Bio", exact=True).fill("Collector since 1999"); await sv.tap()
        await expect(dlg).to_be_hidden(timeout=30000); await expect(pg.get_by_text("Profile saved")).to_be_visible()
        row = q(f"personal_social_identities?user_id=eq.{m.id}&select=username,display_name,bio,audience")
        check("the first save creates the personal profile record", row == [{"username": name.lower(), "display_name": "Meek Test", "bio": "Collector since 1999", "audience": "only_me"}], row)
        acct = q(f"profiles?id=eq.{m.id}&select=username,seller_status,full_name")[0]
        check("the account name, seller status and legal name are untouched", acct == {"username": name, "seller_status": "approved", "full_name": "Test Seller"}, acct)
    except Exception:
        print((await pg.locator("body").aria_snapshot())[-2500:]); await pg.screenshot(path=f"{D}/failure.png"); raise
    finally: await br.close()
    # --- a fresh session, as after closing and reopening
    br, pg = await open_as(p, m)
    try:
        edit = await to_profile(pg, name); dlg = pg.locator("[data-personal-dialog]")
        await expect(pg.get_by_role("heading", level=1, name="Meek Test")).to_be_visible(); check("after reopening, the saved name is shown", True)
        await expect(pg.locator(".personal-portrait img")).to_be_visible(timeout=30000); check("after reopening, the profile picture is shown", True)
        await expect(pg.locator(".personal-cover img").first).to_be_visible(timeout=30000); check("after reopening, the cover photo is shown", True)
        await edit.tap(); check("after reopening, the saved bio is in the form", await dlg.get_by_label("Bio", exact=True).input_value() == "Collector since 1999")
        await pg.screenshot(path=f"{D}/3_reopened.png")
    except Exception:
        print((await pg.locator("body").aria_snapshot())[-2500:]); await pg.screenshot(path=f"{D}/failure.png"); raise
    finally: await br.close()

async def plain_member(p, run):
    """An ordinary member: not a seller, nothing verified, no agreement on file, no personal profile record."""
    m = Member("pp", run, {"onboarding_completed": False}); accept_agreements(m); name = q(f"profiles?id=eq.{m.id}&select=username")[0]["username"]
    br, pg = await open_as(p, m)
    try:
        edit = await to_profile(pg, name); dlg = pg.locator("[data-personal-dialog]"); await edit.tap()
        await dlg.get_by_label("Bio", exact=True).fill("Just collecting"); await dlg.get_by_role("button", name="Save profile", exact=True).tap()
        await expect(dlg).to_be_hidden(timeout=30000)
        row = q(f"personal_social_identities?user_id=eq.{m.id}&select=bio")
        check("an ordinary unverified member saves a profile with no seller or payment step", row == [{"bio": "Just collecting"}], row)
    except Exception:
        print((await pg.locator("body").aria_snapshot())[-2500:]); await pg.screenshot(path=f"{D}/failure_plain.png"); raise
    finally: await br.close()

async def main():
    run = uuid.uuid4().hex[:6]
    async with async_playwright() as p:
        await full_journey(p, run); await plain_member(p, run)
    done(); sys.exit(0 if all(res) else 1)
asyncio.run(main())
