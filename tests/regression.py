"""瀏覽器流程測試：python tests/regression.py（需要 Playwright 和 Chrome）。"""
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
results = []


def check(name, actual, passed):
    print('PASS' if passed else 'FAIL', name, str(actual)[:70])
    results.append(bool(passed))


def text(page, sel):
    return page.locator(sel).inner_text()


with sync_playwright() as driver:
    browser = driver.chromium.launch(channel='chrome')
    page = browser.new_page(viewport={'width': 1280, 'height': 800})
    page.route('http**/*', lambda route: route.abort())
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto((root / 'index.html').as_uri())
    page.set_default_timeout(3000)

    check('範例自動整理', text(page, '#verdict'), '先補齊' in text(page, '#verdict'))
    check('依據原文標記', page.locator('#marked mark').count(), page.locator('#marked mark').count() >= 8)
    check('欄位自動帶入', page.input_value('#budget'), page.input_value('#budget') == '4000' and page.input_value('#consent') == 'unknown')
    check('時間表事件', text(page, '#grid'), '搬家' in text(page, '#grid') and '迎接小孩' in text(page, '#grid'))
    check('急症合計', text(page, '#billTotal'), text(page, '#billTotal') == 'NT$54,600')

    check('認養資格列入待辦', text(page, '#todo'), '認養資格' in text(page, '#todo'))
    page.select_option('#eligible', 'barred')
    check('不得認養的情形就停', text(page, '#verdict'), '不要帶牠回家' in text(page, '#verdict'))
    page.select_option('#eligible', 'ok')
    page.select_option('#consent', 'yes')
    page.select_option('#backup', 'yes')
    page.fill('#fund', '60000')
    check('補齊後可以認養', text(page, '#verdict'), '可以開始認養' in text(page, '#verdict'))
    check('一年內提醒', text(page, '#reminders'), '搬家' in text(page, '#reminders'))

    page.select_option('#consent', 'no')
    check('房東不同意就停', text(page, '#verdict'), '不要帶牠回家' in text(page, '#verdict'))

    page.fill('#story', '想認養一隻貓，房東同意養寵物。下個月要搬家。室友對貓毛過敏。')
    page.click('#read')
    check('貓的急症情境', text(page, '#tabs'), '尿道阻塞' in text(page, '#tabs'))
    check('過敏列入待辦', text(page, '#todo'), '過敏' in text(page, '#todo'))

    page.fill('#c_name', '米米')
    check('接力卡同步', text(page, '#cardList'), '米米' in text(page, '#cardList') and '2027/02/17' in text(page, '#cardList'))

    check('頁尾寫明送交後的限制', '', '不能再認養' in text(page, 'footer'))
    check('聲明在結果區、整頁一次', page.inner_text('#intake').count('不能取代獸醫師'), page.locator('#intake .advice').is_visible() and page.inner_text('body').count('不能取代獸醫師') == 1)

    page.reload()
    check('重新整理保留內容', page.input_value('#c_name'), page.input_value('#c_name') == '米米')

    page.set_viewport_size({'width': 390, 'height': 844})
    overflow = page.evaluate('document.documentElement.scrollWidth - window.innerWidth')
    check('手機版不超出', overflow, overflow <= 0)
    check('沒有程式錯誤', errors, not errors)
    browser.close()

assert all(results), results
