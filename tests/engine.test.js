'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/engine.js');

const STORY = '我在板橋租房子，房東還沒問過。現在一個人住，平常七點下班。明年公司可能把我調到高雄，兩年後想結婚，三年後想生小孩。每個月可以花兩千五，戶頭有兩萬可以應急。爸媽住台中，沒辦法幫忙。';

const READY = {
  species: 'dog', size: 'm', age: 'adult', eligible: 'ok', housing: 'own', consent: 'yes', household: 'agree',
  allergy: 'none', time: 'enough', budget: 4000, fund: 60000, backup: 'yes', events: [],
};

test('中文與阿拉伯金額', () => {
  const cases = { 兩千五: 2500, 兩萬: 20000, '1.5萬': 15000, 三千: 3000, 一萬二: 12000, 五千: 5000, 2500: 2500, '1萬': 10000 };
  for (const [s, n] of Object.entries(cases)) assert.equal(P.toNumber(s), n, s);
});

test('時間詞', () => {
  assert.equal(P.parseTime('明年要調到高雄').years, 1);
  assert.equal(P.parseTime('後年想結婚').years, 2);
  assert.equal(P.parseTime('三年後想生小孩').years, 3);
  assert.equal(P.parseTime('兩三年內換工作').years, 2.5);
  assert.equal(P.parseTime('半年後搬家').years, 0.5);
  assert.equal(P.parseTime('2029年出國').years, 3);
  assert.equal(P.parseTime('畢業後去新竹').label, '畢業後');
  assert.equal(P.parseTime('每天遛狗').label, null);
  // 多久和什麼時候分開讀
  const t = c => { const x = P.parseTime(c); return [x.label, x.span]; };
  assert.deepEqual(t('到外地拍片兩個月'), [null, '2 個月']);
  assert.deepEqual(t('兩個月後要到外地拍片'), ['2 個月後', null]);
  assert.deepEqual(t('明年要到外地拍片兩個月'), ['明年', '2 個月']);
  assert.deepEqual(t('下個月起出差三個月'), ['今年內', '3 個月']);
  assert.deepEqual(t('公司要派我去越南兩年'), [null, '2 年']);
  assert.deepEqual(t('去澳洲打工一年半'), [null, '1 年半']);
  assert.deepEqual(t('要去日本受訓半年'), [null, '半年']);
  assert.deepEqual(t('再過兩個月要搬家'), ['2 個月後', null]);
  assert.deepEqual(t('兩年左右會搬家'), ['2 年後', null]);
  assert.deepEqual(t('這兩年可能結婚'), ['2 年內', null]);
  assert.deepEqual(t('要住院兩個禮拜'), [null, '2 個星期']);
  assert.deepEqual(t('常常飛出去一兩個禮拜'), [null, '1 到 2 個星期']);
  assert.deepEqual(t('下半年要搬家'), ['今年內', null]);
  // 已經過去的時間和頻率，不當成往後的安排
  for (const c of ['住了三年', '我三年前搬來', '每兩個月出差一次', '工作五年了想換', '跟交往六年的女友分開']) {
    const x = P.parseTime(c);
    assert.deepEqual([c, x.label, x.span], [c, null, null]);
  }
  assert.equal(P.parseTime('已經懷孕五個月了').label, '約 4 個月後');
});

test('示範敘述的欄位與依據原文', () => {
  const s = P.extractSlots(STORY);
  assert.equal(s.housing.value, 'rent');
  assert.equal(s.consent.value, 'unknown');
  assert.equal(s.household.value, 'alone');
  assert.equal(s.budget.value, 2500);
  assert.equal(s.fund.value, 20000);
  assert.equal(s.backup.value, 'no');
  assert.ok(STORY.includes(s.consent.evidence));
});

test('示範敘述的生活事件與年份', () => {
  const events = P.extractEvents(STORY);
  assert.deepEqual(events.map(e => [e.type, e.years]), [['move', 1], ['partner', 2], ['baby', 3]]);
  assert.equal(events[0].uncertain, true);
});

test('否定句與現況敘述不算事件', () => {
  assert.equal(P.extractEvents('我不打算生小孩').length, 0);
  assert.equal(P.extractEvents('爸媽住台中，工作很穩定不加班').length, 0);
});

test('過敏算成現在的條件', () => {
  const events = P.extractEvents('我男友對貓毛過敏');
  assert.deepEqual(events.map(e => [e.type, e.years]), [['allergy', 0]]);
  // 只說現在住哪裡、和誰住，不算變動
  for (const c of ['我在台北租房子', '在台中租套房', '我跟爸媽住']) assert.deepEqual([c, P.extractEvents(c)], [c, []]);
  assert.deepEqual(P.extractEvents('明年租約到期要搬家').map(e => e.type), ['move']);
});

test('條件齊全可以開始認養', () => {
  assert.equal(P.evaluate(READY).level, 1);
});

test('房東不同意時維持最嚴格結論', () => {
  const r = P.evaluate({ ...READY, housing: 'rent', consent: 'no', budget: 30000, fund: 500000 });
  assert.equal(r.level, 3);
});

test('急用金不足時算出存錢月數', () => {
  const r = P.evaluate({ ...READY, fund: 20000, budget: 4000 });
  assert.equal(r.level, 2);
  const item = r.items.find(x => x.title.startsWith('急用金'));
  const spare = 4000 - P.cost('dog').monthly;
  assert.ok(item.action.includes(spare.toLocaleString('en-US')));
  assert.ok(item.action.includes(`約 ${Math.ceil((r.emergency.total - 20000) / spare)} 個月`));
});

test('急症情境逐項加總', () => {
  const s = P.scenario('dog', 'm', 'gut');
  assert.equal(s.total, s.items.reduce((t, x) => t + x[1], 0));
  assert.equal(s.total, 54600);
  assert.equal(s.night, 80400);
  assert.equal(P.scenario('cat', 's', 'urinary').total, 28500);
  assert.equal(P.scenario('cat', 's', 'fracture').key, 'gut');
});

test('年支出來自 2023 年調查', () => {
  assert.equal(P.cost('dog').monthly, 2508);
  assert.equal(P.cost('cat').monthly, 2048);
  assert.equal(P.cost('dog').essentialMonthly, 1505);
  assert.equal(P.cost('dog').years15, 451395);
});

test('15 年時間表把事件放進正確年份', () => {
  const t = P.timeline({ ...READY, events: P.extractEvents(STORY) });
  assert.equal(t.length, 15);
  assert.equal(t[0].events[0].type, 'move');
  assert.equal(t[2].events[0].type, 'baby');
  assert.equal(t[0].petAge, 3);
  assert.equal(t[14].spend, 451395);
  // 外派兩年排進每一年；只寫多久的列在時間未定
  const abroad = P.extractEvents('明年公司要派我去越南兩年。');
  const away = abroad.find(e => e.type === 'away');
  assert.equal(P.whenText(away), '明年，為期 2 年');
  const covered = P.timeline({ species: 'dog', age: 'adult', events: [away] }).filter(y => y.events.length).map(y => y.year);
  assert.deepEqual(covered, [1, 2]);
  const film = P.extractEvents('我是攝影助理，要跟著劇組到外地拍片兩個月。').find(e => e.type === 'away');
  assert.deepEqual([film.years, P.whenText(film)], [null, '時間未定，為期 2 個月']);
});

test('一年內的搬家列為提醒，不擋認養', () => {
  const r = P.evaluate({ ...READY, events: P.extractEvents('下個月要搬家') });
  assert.equal(r.level, 1);
  assert.ok(r.reminders.some(x => x.title.includes('搬家')));
});

test('沒寫到的欄位列為待補，不當成零', () => {
  const r = P.evaluate({ ...READY, budget: null, fund: null });
  assert.equal(r.level, 2);
});

test('敘述裡提到想養貓', () => {
  assert.equal(P.extractSlots('想認養一隻貓').species.value, 'cat');
});

test('熟齡期依認養年齡出現在時間表', () => {
  const t = P.timeline({ ...READY, species: 'dog', age: 'adult', events: [] });
  assert.equal(t.find(y => y.seniorStart).petAge, 8);
  assert.equal(P.timeline({ ...READY, species: 'cat', age: 'adult', events: [] }).find(y => y.seniorStart).petAge, 10);
  assert.equal(P.timeline({ ...READY, species: 'dog', age: 'senior', events: [] })[0].seniorStart, true);
  assert.equal(P.SENIOR.yearly, 10600);
});

test('夜間急診比門診時間貴，檢查與手術加成 50%', () => {
  const s = P.scenario('dog', 'm', 'fracture');
  assert.equal(s.total, 76000);
  assert.equal(s.night, 112500);
});

test('認養人資格：未成年和動保法第 33 條之 1 停在最嚴格結論', () => {
  assert.equal(P.evaluate({ ...READY, eligible: 'minor' }).level, 3);
  const r = P.evaluate({ ...READY, eligible: 'barred' });
  assert.equal(r.level, 3);
  assert.match(r.items[0].title, /33 條之 1/);
  assert.equal(P.evaluate({ ...READY, eligible: 'unknown' }).level, 2);
  assert.equal(P.extractSlots('我今年17歲，想養一隻貓').eligible.value, 'minor');
  assert.equal(P.extractSlots('我今年28歲，想養一隻貓').eligible, undefined);
});

test('提醒列出飼主教育和熟齡犬貓福利', () => {
  const r = P.evaluate({ ...READY, age: 'senior' });
  assert.ok(r.reminders.some(x => x.action.includes('飼主責任教育')));
  assert.ok(r.reminders.some(x => x.title.includes('熟齡')));
});
