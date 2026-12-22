from pathlib import Path
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parents[1]
results=[]
def check(key,actual,passed):
 print("PASS" if passed else "FAIL",key,str(actual)[:65])
 results.append(bool(passed))
def txt(id):return page.locator('#'+id).text_content()
def fill(id,v):page.locator('#'+id).fill(v)
def click(id):page.locator('#'+id).click()
def load():
 page.goto((root/'index.html').as_uri())
 page.set_default_timeout(2000)
def stable():
 load()
 page.locator('#scenarioTabs button').last.click()
def day(d,u):
 fill('newDrinkMl',d)
 fill('newUrineCount',u)
 click('addDayBtn')
def note(t):
 fill('note',t)
 click('infer')
with sync_playwright() as driver:
 browser=driver.chromium.launch(channel="chrome",args=['--disable-gpu'])
 page=browser.new_page()
 page.route("http**/*",lambda route:route.abort())
 page.on("pageerror",lambda e:check('JS',e,False))
 load()
 page.evaluate("setPreset('impulse');testGuard();setPreset('ready')")
 check('換家庭',txt('guardOut'),'暫緩飼養' not in txt('guardOut'))
 page.evaluate("testGuard(); housingPetAllowed.click()")
 check('改資料',txt('guardOut'),'暫緩' in txt('verdictBanner') and not txt('guardOut'))
 check('急診目標',None,'100% 覆蓋' not in page.inner_text('body'))
 check('生活變動',None,page.locator('#life').count()==1)
 if page.locator('#life').count():
  for s,k in [('我下月要搬家，房東不准養','暫緩'),('輪夜班','代班'),('咕咕','複核'),('','尚未')]:
   fill('life',s)
   check(s,txt('flow'),k in txt('flow'))
 browser.close()
assert all(results), results
