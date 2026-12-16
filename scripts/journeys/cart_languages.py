import os,sys,asyncio,uuid
sys.path.insert(0,'/dev-server/scripts/journeys')
from market_screen import page_for,enter
from common import *
from playwright.async_api import async_playwright,expect
async def main():
 run=uuid.uuid4().hex[:8]; u=Member('lng',run,ADDRESS); accept_agreements(u); seller=Member('lns',run,SELLER); test_seller_account(seller.id,'/tmp/browser/cartlangs')
 from marketplace import listing
 l=must(*listing(seller,f'Language item {run}',price=120,listing_type='buy_now'))[0]
 must(*u.rest('POST','orders?select=id',{'listing_id':l['id'],'buyer_id':u.id,'seller_id':seller.id,'title':l['title'],'amount':124,'shipping_amount':4,'quantity':1,'item_image_url':l['image_url'],'status':'pending','payment_status':'awaiting_payment','ship_name':'Test Buyer','ship_address':'1 Centre St','ship_city':'New York','ship_state':'NY','ship_zip':'10007','ship_country':'US'}))
 WORDS={'🇪🇸 Español':['Resumen del pedido','Pagar $','Artículos','Envío','Visitar tienda','Enviar a:'],'🇫🇷 Français':['Récapitulatif de la commande','Payer $','Articles','Voir la boutique'],'🇩🇪 Deutsch':['Bestellübersicht','Zur Kasse $','Artikel','Shop besuchen'],'🇧🇷 Português':['Resumo do pedido','Finalizar compra $','Itens','Visitar loja'],'🇯🇵 日本語':['注文内容','購入手続き $','商品','ストアを見る'],'🇨🇳 中文':['订单摘要','结账 $','商品','访问店铺'],'🇺🇸 English':['Order summary','Checkout $','Items','Visit store']}
 async with async_playwright() as p:
  br,pg=await page_for(p,u.id)
  try:
   for name,title in [('🇪🇸 Español','Mi carrito'),('🇫🇷 Français','Mon panier'),('🇩🇪 Deutsch','Mein Warenkorb'),('🇧🇷 Português','Meu carrinho'),('🇯🇵 日本語','カート'),('🇨🇳 中文','我的购物车'),('🇺🇸 English','My Cart')]:
    button=pg.get_by_role('button',name=name,exact=True)
    async with pg.expect_response(lambda r:'/api/public/beta-status' in r.url) as access:
     await pg.goto('http://localhost:8080/settings?section=language',wait_until='domcontentloaded')
    if not (await (await access.value).json()).get('ok'):
     await expect(pg.get_by_label('Beta password')).to_be_visible()
     await pg.get_by_label('Beta password').fill(os.environ['BETA_PASSWORD'])
     await pg.get_by_role('button',name='Enter beta',exact=True).click()
     await expect(pg.get_by_label('Beta password')).to_be_hidden()
    await expect(pg.get_by_test_id('beta-checking')).to_be_hidden()
    from market_screen import through_gates
    await through_gates(pg,button)
    reward=pg.get_by_role('dialog').filter(has_text='streak').get_by_role('button',name='Close')
    try: await expect(reward).to_be_visible(timeout=2500); await reward.click(); await expect(reward).to_be_hidden()
    except AssertionError: pass
    async with pg.expect_response(lambda r:r.request.method=='PATCH' and '/profiles' in r.url) as saved:
     await button.click()
    assert (await saved.value).status<300
    await pg.goto('http://localhost:8080/cart',wait_until='domcontentloaded')
    await expect(pg.get_by_role('heading',name=title,exact=True)).to_be_visible(); await expect(pg.get_by_test_id('cart-item')).to_have_count(1,timeout=30000); main=pg.locator('#main-content')
    for w in WORDS[name]: await expect(main).to_contain_text(w,timeout=30000)
    print('PASS cart with an item in',name,'shows',len(WORDS[name])+1,'translated lines:',', '.join(WORDS[name]))
   await pg.set_viewport_size({'width':375,'height':812})
   await expect(pg.get_by_role('heading',name='My Cart',exact=True)).to_be_visible()
   assert await pg.evaluate('document.documentElement.scrollWidth <= window.innerWidth'); print('PASS phone cart without horizontal clipping')
   await pg.screenshot(path='/tmp/browser/cartlangs/phone.png')
  except Exception:
   print(await pg.locator('body').aria_snapshot()); raise
  finally:
   await br.close(); restore('/tmp/browser/cartlangs')
asyncio.run(main())
