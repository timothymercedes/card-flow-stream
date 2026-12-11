"""Pays one Stripe TEST MODE embedded checkout with the 4242 test card in a real browser.
Usage: pay.py <pk_test_...> <client_secret>. Serves a tiny page on 127.0.0.1:55470. Refuses any key that is not a test key."""
import asyncio, re, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.async_api import async_playwright, expect

PK, SECRET = sys.argv[1], sys.argv[2]
if not PK.startswith("pk_test_"):
    sys.exit("refusing: not a Test Mode key")
PAGE = """<!doctype html><html><body><div id="checkout"></div><script src="https://js.stripe.com/v3/"></script><script>
(async () => { const s = Stripe(%r); const c = await s.initEmbeddedCheckout({ fetchClientSecret: async () => %r }); c.mount('#checkout'); })();
</script></body></html>""" % (PK, SECRET)

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        body = (b"<html><body><h1 id='done'>done</h1></body></html>" if self.path.startswith("/done.html") else PAGE.encode())
        self.send_response(200); self.send_header("Content-Type", "text/html"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass

async def main():
    HTTPServer.allow_reuse_address = True
    srv = HTTPServer(("127.0.0.1", 55470), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    expect.set_options(timeout=45_000)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await (await browser.new_context(viewport={"width": 1280, "height": 1800})).new_page()
        try:
            await page.goto("http://127.0.0.1:55470/", wait_until="domcontentloaded")
            f = page.frame_locator("iframe[name='embedded-checkout']")
            await expect(f.get_by_label("Card number")).to_be_visible()
            email = f.get_by_label("Email")
            if await email.count():
                await email.fill("pickup-test@example.com")
            await f.get_by_label("Card number").fill("4242 4242 4242 4242")
            await f.get_by_label("Expiration").fill("12 / 34")
            await f.get_by_placeholder("CVC").fill("123")
            name = f.get_by_label("Cardholder name")
            if await name.count():
                await name.fill("Pickup Test")
            zipc = f.get_by_label("ZIP")
            if await zipc.count():
                await zipc.fill("14202")
            await f.get_by_test_id("hosted-payment-submit-button").click()
            await expect(page).to_have_url(re.compile(r"/done\.html"))
            print("test card payment submitted and confirmed by the payment form")
        except Exception:
            try: print(await f.locator("body").aria_snapshot())
            except Exception: pass
            raise
        finally:
            await browser.close(); srv.shutdown()

asyncio.run(main())
