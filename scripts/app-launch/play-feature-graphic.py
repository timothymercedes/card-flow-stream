import asyncio, base64
from pathlib import Path
from playwright.async_api import async_playwright
R=Path("/dev-server/src/assets")
def uri(p, mime): return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()
logo=uri(R/"logo.png","image/png")
tiles=[uri(R/"departments"/f"{n}.webp","image/webp") for n in ["electronics","fashion","automotive","collectibles","tools","home"]]
html=f"""<html><body style="margin:0"><div id="g" style="width:1024px;height:500px;position:relative;overflow:hidden;background:radial-gradient(120% 140% at 0% 0%,#0f2a25 0%,#060b14 55%,#05080f 100%);font-family:'Noto Sans','DejaVu Sans',Arial,sans-serif;color:#fff">
<div style="position:absolute;right:-30px;top:-20px;width:520px;height:540px;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;transform:rotate(-6deg)">
{''.join(f'<div style="border-radius:18px;overflow:hidden;border:1px solid rgba(255,255,255,.12)"><img src="{t}" style="width:100%;height:100%;object-fit:cover"></div>' for t in tiles)}
</div>
<div style="position:absolute;inset:0;background:linear-gradient(90deg,#05080f 0%,#05080f 38%,rgba(5,8,15,.82) 52%,rgba(5,8,15,.15) 100%)"></div>
<div style="position:absolute;left:56px;top:70px;width:520px">
<div style="display:flex;align-items:center;gap:16px"><img src="{logo}" style="width:84px;height:84px;border-radius:18px"><div style="font-size:44px;font-weight:900;letter-spacing:.5px">PULL<span style="color:#10c98f">BID</span> <span style="color:#ff2d3d">LIVE</span></div></div>
<div style="margin-top:34px;font-size:46px;line-height:1.08;font-weight:900">Live shopping.<br>Real-time auctions.<br><span style="color:#10c98f">Every category.</span></div>
<div style="margin-top:20px;font-size:20px;color:#b8c2d0">Marketplace · PB Store · PB Bazaar · Community</div>
</div></div></body></html>"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True)
        pg=await b.new_page(viewport={"width":1024,"height":500})
        await pg.set_content(html); await pg.wait_for_function("Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)")
        await pg.locator("#g").screenshot(path="/tmp/browser/feature/play-feature-graphic-1024x500.png")
        await b.close()
asyncio.run(main())
