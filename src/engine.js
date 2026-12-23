/**
 * PawCommit TW：讀懂準飼主的生活描述，排出 15 年照顧計畫。
 * 1. 斷句 → 生活事件判讀模型（events_model.js）→ 時間解析 → 否定與意向判斷
 * 2. 住處、同住人、過敏、預算、存款、接手人等欄位抽取，並保留原文依據
 * 3. 分級規則：任一底線未過，就維持最嚴格的結論
 * 4. 花費與急症情境只用 data.js 裡附出處的數字
 */
(function (root) {
  'use strict';
  const MODEL = typeof require === 'function' ? require('./events_model.js') : root.EVENT_MODEL;
  const DATA = typeof require === 'function' ? require('./data.js') : root.PC_DATA;

  const NEGATION = /(不打算|沒打算|沒有打算|沒有要|沒要|不會|不想|不考慮|沒考慮|沒有計畫|不用|不太|沒有|不)/;
  const TIME_WORDS = /大後年|後年|明年|今年|下半年|上半年|年底|年初|下下個月|下個月|下月|這個月|最近|接下來|(?:[0-9零一二兩三四五六七八九十半幾]+)(?:年|個月)(?:後|內|左右|之後|以後)?|畢業(?:以後|之後|後)|退休(?:以後|之後|後)|之後|以後|將來|未來/g;
  const INTENT = /打算|想|可能|也許|或許|要|會|預計|準備|考慮|計畫|計劃|快|即將|將|得|剛|最近|正在|需要|確診|中風|懷孕/;
  const HEDGE = /可能|也許|或許|考慮|看看|說不定|不確定|希望/;
  const CLAUSE = /[，。；、！？,.;!?\n]+|然後|接著|還有(?=[^，]{0,3}(?:想|要|打算))/;
  const SENTENCE = /[。！？!?\n]+/;
  const NUM = '[0-9]+(?:\\.[0-9]+)?|[零一二兩三四五六七八九十百千萬]+(?:[0-9]+)?';

  const digit = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

  /** 中文或阿拉伯數字：兩千五 → 2500、一萬二 → 12000、1.5萬 → 15000 */
  function toNumber(s) {
    if (s == null) return null;
    let t = String(s).replace(/,/g, '').trim();
    if (/^[0-9]+(\.[0-9]+)?$/.test(t)) return Number(t);
    const wan = t.match(/^([0-9]+(?:\.[0-9]+)?)萬([0-9]*)$/);
    if (wan) return Number(wan[1]) * 10000 + (wan[2] ? Number(wan[2]) * (wan[2].length === 1 ? 1000 : 1) : 0);
    const qian = t.match(/^([0-9]+)千([0-9]?)$/);
    if (qian) return Number(qian[1]) * 1000 + (qian[2] ? Number(qian[2]) * 100 : 0);
    let total = 0, section = 0, num = 0, lastUnit = 1;
    for (const ch of t) {
      if (ch in digit) num = digit[ch];
      else if (/[0-9]/.test(ch)) num = num * 10 + Number(ch);
      else {
        const unit = { 十: 10, 百: 100, 千: 1000, 萬: 10000 }[ch];
        if (!unit) return null;
        if (unit === 10000) { total = (total + section + num) * 10000; section = 0; }
        else section += (num || 1) * unit;
        lastUnit = unit;
        num = 0;
      }
    }
    // 「兩千五」這類省略單位的尾數
    if (num && lastUnit >= 100 && !/零/.test(t)) num *= lastUnit / 10;
    return total + section + num;
  }

  const spanLabel = (n, unit) => (n === 1.5 && unit === '年' ? '1 年半' : n === 0.5 ? '半年' : `${n} ${unit}`);

  /**
   * 一段數量（兩個月、三年、半年）是「什麼時候」還是「多久」
   * 時間點：兩年後、三個月內、再過兩個月、放在句首的「兩年左右會搬」
   * 為期多久：去外地拍片兩個月、外派三年、這三個月都在外面
   * 其他：住了三年、三年前、每兩個月，和往後的安排沒有關係
   */
  function quantityKind(before, after) {
    if (/^(前|以前|之前|來|有?[一二兩三四五六七0-9]+[天次])/.test(after)) return 'other';
    if (/(每隔?|[上下]|交往|認識|合租|在一起|結婚|肚子)$/.test(before)) return 'other';
    if (/(這|未來|接下來|今後|往後)$/.test(before)) return /^(都|一直|會?常|會?很|會?比較|會?每)/.test(after) ? 'span' : 'within';
    if (/^(之?後|以後|之?內|以內)/.test(after)) return 'point';
    if (/(再過?|過個?|等個?|還有|還要|剩下?|不到)$/.test(before) && !/(超過|不過|經過)$/.test(before)) return 'point';
    if (/^(多|左右)?了/.test(after) || /(了|過|已經|已)(快|將近|大概|大約)?$/.test(before)) return 'other';
    if (/^(我|他|她|我們|大概|大約|可能|應該|差不多|預計|最快|頂多)*$/.test(before) && /^(左右)?(就|會|要|想|打算|可能|應該|預計|準備)/.test(after)) return 'point';
    return 'span';
  }

  /**
   * 回傳 {years, label, span, spanYears}
   * years、label 是什麼時候發生，years 為 null 表示時間未定；span 是持續多久，沒寫就是 null
   */
  function parseTime(clause) {
    const c = clause.replace(/\s/g, '');
    const out = { years: null, label: null, span: null, spanYears: null, timed: false };
    const point = (years, label) => { if (out.label == null) { out.years = years; out.label = label; } };

    // 懷孕幾個月說的是已經過了多久，換算成離預產期還有多久
    const pregnant = c.match(new RegExp(`懷孕(?:快|已經|大概)?(${NUM})個(?:多)?月`));
    if (pregnant) {
      const left = Math.max(1, 9 - (toNumber(pregnant[1]) || 9));
      return { ...out, years: Math.round(left / 12 * 10) / 10, label: `約 ${left} 個月後`, timed: true };
    }
    if (/大後年/.test(c)) point(3, '3 年後');
    else if (/後年/.test(c)) point(2, '2 年後');
    else if (/明年/.test(c)) point(1, '明年');
    const cal = c.match(/20([2-4][0-9])年/);
    if (cal) { const y = 2000 + Number(cal[1]) - 2026; if (y >= 0) point(y, `${2000 + Number(cal[1])} 年`); }

    const Q = new RegExp(`([一二兩三四五六七八九])([二兩三四五六七八九十])(年|個月|個禮拜|個星期)|(${NUM})(年半|個半月|個多月|個月|年|個禮拜|個星期)|(半年)`, 'g');
    for (const m of c.matchAll(Q)) {
      const before = c.slice(0, m.index), after = c.slice(m.index + m[0].length);
      let n, unit, label;
      if (m[1]) {
        const a = digit[m[1]], b = digit[m[2]] || 10;
        if (a >= b) continue;
        n = (a + b) / 2; unit = /禮拜/.test(m[3]) ? '個星期' : m[3]; label = `${a} 到 ${b} ${unit}`;
      } else if (m[6]) { n = 0.5; unit = '年'; label = '半年'; } else {
        n = toNumber(m[4]); unit = m[5][0] === '年' ? '年' : /月/.test(m[5]) ? '個月' : '個星期';
        if (!n || (unit === '年' && n > 30) || (unit === '個月' && n > 120)) continue;
        if (/半/.test(m[5])) n += 0.5;
        label = spanLabel(n, unit);
      }
      if (unit !== '個星期') out.timed = true;
      const years = unit === '年' ? n : Math.round(n / (unit === '個月' ? 12 : 52) * 10) / 10;
      const kind = quantityKind(before, after);
      if (kind === 'point') point(years, `${label}${/^(之|以)?內/.test(after) || m[6] ? '內' : m[1] ? '內' : '後'}`);
      else if (kind === 'within') point(years, `${label}內`);
      else if (kind === 'span' && !out.span) {
        if (/(這|未來|接下來|今後|往後)$/.test(before)) point(0, '今年內');
        out.span = label;
        out.spanYears = years;
      }
    }
    if (/下下個月|下個月|下月|這個月|最近|今年|年底|下半年|上半年|接下來|快要|即將|剛/.test(c)) point(0, '今年內');
    if (out.label == null) {
      const age = c.match(/[0-9一二兩三四五六七八九十]+歲(前|後)?/);
      if (/畢業/.test(c)) out.label = '畢業後';
      else if (/退休/.test(c)) out.label = '退休後';
      else if (age) out.label = age[0];
      else if (/之後|以後|將來|未來/.test(c)) out.label = '之後';
    }
    if (out.label) out.timed = true;
    return out;
  }

  function normalize(text) {
    return String(text || '').normalize('NFKC').toLowerCase().replace(TIME_WORDS, '').replace(/[0-9]+/g, '0');
  }

  function grams(text) {
    const out = new Set();
    for (const clause of normalize(text).split(/[\s，。；！？、,.;!?~～()（）「」『』"'\-—_=+*/\\|…]+/).filter(Boolean)) {
      const s = '^' + clause + '$';
      for (let size = 1; size <= 3; size++) {
        for (let i = 0; i + size <= s.length; i++) {
          const g = s.slice(i, i + size);
          if (g !== '^' && g !== '$') out.add(g);
        }
      }
    }
    return out;
  }

  function lexiconHits(text) {
    const hit = new Set(), neg = new Set();
    for (const clause of normalize(text).split(/[\s，。；！？、,.;!?]+/).filter(Boolean)) {
      for (const [code, words] of Object.entries(MODEL.lexicon)) {
        for (const w of words) {
          let i = clause.indexOf(w);
          while (i >= 0) {
            (NEGATION.test(clause.slice(Math.max(0, i - 4), i)) ? neg : hit).add(code);
            i = clause.indexOf(w, i + 1);
          }
        }
      }
    }
    return { hit, neg };
  }

  const sigmoid = z => 1 / (1 + Math.exp(-z));

  /** 回傳每一類的機率與判定結果 */
  function classify(clause) {
    const g = grams(clause);
    const z = MODEL.bias.slice();
    if (g.size) {
      const v = 1 / Math.sqrt(g.size);
      for (const x of g) {
        const row = MODEL.row(x);
        if (!row) continue;
        for (let k = 0; k < z.length; k++) z[k] += row[k] * v;
      }
    }
    const { hit, neg } = lexiconHits(clause);
    const n = MODEL.labels.length;
    MODEL.labels.forEach((code, k) => {
      if (hit.has(code)) z[k] = z[k];
      if (hit.has(code)) MODEL.lexiconWeights[k].forEach((w, j) => { z[j] += w; });
      if (neg.has(code)) MODEL.lexiconWeights[n + k].forEach((w, j) => { z[j] += w; });
    });
    const probs = z.map(sigmoid);
    const labels = MODEL.labels.filter((code, k) => probs[k] >= MODEL.threshold && !(neg.has(code) && !hit.has(code)));
    return { labels, probs: Object.fromEntries(MODEL.labels.map((c, k) => [c, probs[k]])) };
  }

  function sentences(text) {
    return String(text || '').split(SENTENCE).map(s => s.trim()).filter(Boolean);
  }

  function clausesOf(sentence) {
    return sentence.split(CLAUSE).map(s => s && s.trim()).filter(Boolean);
  }

  const PRESENT = { allergy: /過敏|氣喘|噴嚏|紅疹|鼻炎/, elder: /照顧|顧|陪|看護|搬來|一起住|接送|中風|失智|臥床/, baby: /懷孕|寶寶|嬰|預產/, health: /住院|開刀|手術|治療|化療|確診/, money: /裁員|減薪|失業|房貸|欠/ };

  // 只是在說現在住哪裡、和誰住，沒有要變動
  const CHANGE = /搬|換|調|遷|到期|收回|不續|續約|退租|剛|才|打算|想|要|會|準備|可能|[年月]後|明年|後年/;
  const LIVING = /^(我|我們|現在|目前|一直|都|還|是)*((住|在)[^，]{0,8}(租|住|買)|(跟|和)[^，]{1,6}住|租(屋|房)|住(在)?)/;
  const settled = (type, clause) => (type === 'move' || type === 'elder' || type === 'partner') && LIVING.test(clause) && !CHANGE.test(clause);

  /** 生活事件清單，每一項都帶原文依據 */
  function extractEvents(text) {
    const events = [];
    for (const sentence of sentences(text)) {
      let lastTime = { years: null, label: null }, lastEvent = null;
      for (const clause of clausesOf(sentence)) {
        const own = parseTime(clause);
        const time = own.label ? own : lastTime;
        if (own.label) lastTime = own;
        const { labels, probs } = classify(clause);
        for (const type of labels) {
          const present = PRESENT[type] && PRESENT[type].test(clause);
          const intended = INTENT.test(clause) || own.timed;
          if (!present && !intended && probs[type] < 0.9) continue;
          if (/^(沒|不)/.test(clause) && NEGATION.test(clause.slice(0, 4))) continue;
          if (settled(type, clause)) continue;
          if (events.some(e => e.type === type)) continue;
          lastEvent = {
            type, name: MODEL.names[type], evidence: clause,
            years: type === 'allergy' ? 0 : time.years,
            when: type === 'allergy' ? '現在' : (time.label || '時間未定'),
            span: own.span, spanYears: own.spanYears,
            uncertain: HEDGE.test(clause), score: probs[type],
          };
          events.push(lastEvent);
        }
        // 「明年要外派，去兩個月」：下一小句只寫了多久，補到前一件事上
        if (own.span && !labels.length && lastEvent && !lastEvent.span && /^(away|busy|health|move|elder|money)$/.test(lastEvent.type)) {
          lastEvent.span = own.span;
          lastEvent.spanYears = own.spanYears;
        }
      }
    }
    return events.sort((a, b) => (a.years ?? 99) - (b.years ?? 99));
  }

  function find(text, re) {
    for (const s of sentences(text)) {
      for (const c of s.split(/[，,；;]+/).map(x => x.trim()).filter(Boolean)) {
        const m = c.match(re);
        if (m) return { match: m, evidence: c };
      }
    }
    return null;
  }

  const WHO = '(?:爸媽|爸爸|媽媽|家人|室友|朋友|男友|女友|男朋友|女朋友|先生|太太|老公|老婆|姊姊|姐姐|哥哥|弟弟|妹妹|鄰居|同事|阿姨|阿嬤|阿公)';

  /** 住處、同住人、預算等欄位，只回傳文字裡有寫到的 */
  function extractSlots(text) {
    const slots = {};
    const set = (key, value, evidence) => { if (!slots[key]) slots[key] = { value, evidence }; };
    let f;
    if ((f = find(text, /(養|認養|領養)[^，。]{0,4}(貓|喵)/))) set('species', 'cat', f.evidence);
    if ((f = find(text, /(養|認養|領養)[^，。]{0,4}(狗|犬)/))) set('species', 'dog', f.evidence);
    // 動物保護法第 5 條：飼主以成年人為限
    if ((f = find(text, /我(?:今年|現在)?(?:才)?([0-9]{1,2})歲/)) && Number(f.match[1]) < 18) set('eligible', 'minor', f.evidence);
    if ((f = find(text, /宿舍/))) set('housing', 'dorm', f.evidence);
    if ((f = find(text, /租(屋|房|的|約)|房東/))) set('housing', 'rent', f.evidence);
    if ((f = find(text, /自己的房子|自己買的|自有住宅|房子是自己的|住自己家|自己家的房子/))) set('housing', 'own', f.evidence);
    if ((f = find(text, /住(在)?(爸媽家|家裡)|跟爸媽住|和爸媽住|跟家人住/))) set('housing', 'family', f.evidence);
    if ((f = find(text, /房東(還)?(沒|未)(問|講|提|確認|表示)|(還沒|沒)(有)?(問|跟)(過)?房東|不(確定|知道)房東/))) set('consent', 'unknown', f.evidence);
    if ((f = find(text, /房東(不准|不給|不讓|不同意|禁止|說不行|說不可以)|禁養|不(准|能)養(寵物)?/))) set('consent', 'no', f.evidence);
    if ((f = find(text, /房東(說)?(同意|可以|答應|ok|沒問題)|(可以|允許)養寵物的(房子|社區)/i))) set('consent', 'yes', f.evidence);
    if ((f = find(text, /一個人住|獨居|自己(一個人)?住(?!的)/))) set('household', 'alone', f.evidence);
    if ((f = find(text, new RegExp(`${WHO}[^，。]{0,6}(不同意|反對|不喜歡|不贊成)`)))) set('household', 'disagree', f.evidence);
    if ((f = find(text, new RegExp(`(${WHO}|全家|大家)[^，。]{0,8}(同意|贊成|支持|很喜歡|喜歡|想養|期待)`)))) set('household', 'agree', f.evidence);
    if ((f = find(text, /(沒有人|沒人|都不會)(會)?過敏/))) set('allergy', 'none', f.evidence);
    else if ((f = find(text, /過敏|氣喘/))) set('allergy', 'yes', f.evidence);
    if ((f = find(text, new RegExp(`(?:每個月|一個月|每月|月)[^，。]{0,10}?(${NUM})\\s*(?:元|塊)?`)))) {
      const n = toNumber(f.match[1]);
      if (n >= 100) set('budget', n, f.evidence);
    }
    if ((f = find(text, new RegExp(`(?:存款|存了|戶頭|急用金|預備金|存有|存到)[^，。]{0,8}?(${NUM})`)))) {
      const n = toNumber(f.match[1]);
      if (n != null) set('fund', n, f.evidence);
    }
    if ((f = find(text, new RegExp(`沒(辦法|有人|人)(可以)?(幫忙|幫我|照顧|顧)|沒人可以(幫|照顧)`)))) set('backup', 'no', f.evidence);
    if ((f = find(text, new RegExp(`(${WHO})[^，。]{0,8}(可以|能|會|願意)(幫忙|幫我|照顧|顧|餵)`)))) {
      set('backup', 'yes', f.evidence);
      slots.backupName = { value: f.match[1], evidence: f.evidence };
    }
    if ((f = find(text, /(早出晚歸|每天加班|十一點(才)?下班|12小時|十二小時)/))) set('time', 'tight', f.evidence);
    if ((f = find(text, /(在家工作|遠距工作|每天都在家|時間很彈性)/))) set('time', 'enough', f.evidence);
    return slots;
  }

  const SCENARIOS = {
    gut: { name: '吃到異物，開刀取出', species: ['dog', 'cat'] },
    fracture: { name: '骨折，打鋼板固定', species: ['dog'] },
    urinary: { name: '公貓尿道阻塞，導尿住院', species: ['cat'] },
  };

  /** 急症情境逐項試算（收費上限，藥品與耗材另計）。total 是門診時間就診，night 是夜間或假日急診 */
  function scenario(species, size, key) {
    const units = species === 'cat' ? 1 : { s: 1, m: 2, l: 3 }[size] || 2;
    const cage = species === 'cat' ? 600 : { s: 800, m: 1000, l: 2500 }[size] || 1000;
    const k = SCENARIOS[key] && SCENARIOS[key].species.includes(species) ? key : 'gut';
    const stay = [['住院 3 天（籠位）', cage * 3], ['住院診察 3 次', 500 * 3], ['點滴 3 天', 600 * 3]];
    const care = {
      gut: [['全血球計數', 800], ['血液生化 8 項', 2400], ['X 光 2 張', 2400], ['X 光判讀', 3000], ['腹部超音波與判讀', 6000],
        ['麻醉引導', 4000], ['吸入麻醉 1 小時', 2000 * units], ['腸切開手術', 25000]],
      fracture: [['全血球計數', 800], ['血液生化 8 項', 2400], ['X 光 4 張', 4800], ['X 光判讀', 3000],
        ['麻醉引導', 4000], ['吸入麻醉 1 小時', 2000 * units], ['骨板內固定手術', 50000]],
      urinary: [['全血球計數', 800], ['血液生化 6 項', 1800], ['血液離子', 600], ['尿液沉渣', 500],
        ['超音波與判讀', 6000], ['鎮靜', 3000], ['公貓導尿', 10000]],
    }[k];
    const sum = list => list.reduce((t, x) => t + x[1], 0);
    const items = [['門診掛號', 200], ['一般診察', 500], ...care, ...stay];
    const total = sum(items);
    // 非門診時間：掛號、診察改急診價（2,000＋700），檢查、治療與手術另加 50%
    const night = total - 700 + 2700 + Math.round(sum(care) * 0.5);
    return { key: k, name: SCENARIOS[k].name, items, total, night };
  }

  // 熟齡：美國獸醫協會（AVMA）2023：貓約 10 歲以上、狗依體型約 8 到 10 歲起，每年至少看診 2 次
  const SENIOR = { dog: 8, cat: 10, yearly: 2 * (200 + 500) + 800 + 2400 + 3000 + 3000 };

  function cost(species) {
    const annual = DATA.annual[species];
    const shares = DATA.annual.shares[species];
    const essentialShare = shares.filter(x => DATA.annual.essential.includes(x[0])).reduce((s, x) => s + x[1], 0);
    return {
      annual,
      monthly: Math.round(annual / 12),
      essentialMonthly: Math.round(annual * essentialShare / 100 / 12),
      years15: annual * 15,
      shares,
    };
  }

  /** 還要存幾個月才補得起急症金額；null 表示預算扣掉日常後沒有剩 */
  function savingPlan(total, fund, budget, monthly) {
    const gap = Math.max(0, total - fund);
    if (!gap) return { gap: 0, months: 0, perMonth: 0 };
    const spare = budget - monthly;
    if (spare <= 0) return { gap, months: null, perMonth: 0 };
    return { gap, months: Math.ceil(gap / spare), perMonth: spare };
  }

  /** 給人看的時間：明年，為期 2 個月 */
  const whenText = e => e.when + (e.span ? `，為期 ${e.span}` : '');

  const SHORT = { move: '搬家', busy: '工作變忙', away: '長期外出', money: '收入減少', health: '生病住院', baby: '迎接小孩', partner: '同住改變', elder: '照顧長輩', allergy: '過敏' };

  const PLANS = {
    move: { now: '找房子時把「可以養寵物」列為條件，簽約前拿到房東書面同意。', then: '搬家後 1 個月內到寵物登記機構變更住址；搬家那幾天讓牠待在固定的房間。' },
    busy: { now: '先找好平日可以幫忙餵食、遛狗或清貓砂的人，讓對方熟悉牠。', then: '固定餵食和散步時段，忙不過來的日子交給接手人。' },
    away: { now: '確認長期照顧的人，並取得對方同意。', then: '把照顧接力卡交給接手人；如果改由對方當飼主，1 個月內辦理變更登記。' },
    money: { now: '急用金先存到一次急症的金額。', then: '重算每月預算，主食、醫療和用品不能省。' },
    health: { now: '接力卡寫第二順位接手人和獸醫院。', then: '住院前先交接飼料、用藥和作息。' },
    baby: { now: '和同住人談好懷孕與育兒期間誰負責餵食、清潔和就醫。', then: '先安排寶寶和牠各自的休息空間，有疑慮時請教獸醫師和婦產科醫師。' },
    partner: { now: '未來要一起住的人也同意養牠，再帶回家。', then: '同住人改變時重新分配照顧工作。' },
    elder: { now: '確認長輩是否怕寵物或過敏，先想好牠的活動範圍。', then: '長輩的動線和牠的休息區分開，照顧工作分給其他家人。' },
    allergy: { now: '請過敏的人先看醫師，並到收容所或中途和貓狗相處看看。', then: '照醫師建議清潔與分區，不能同住時先找好接手人。' },
  };

  const VERDICTS = {
    1: { title: '條件到位，可以開始認養', tone: 'go' },
    2: { title: '先補齊下面幾件事，再去認養', tone: 'fix' },
    3: { title: '現在先不要帶牠回家', tone: 'stop' },
  };

  /** profile 是表單欄位加上事件清單，回傳結論與待辦 */
  function evaluate(profile) {
    const p = profile;
    const c = cost(p.species);
    const emergency = scenario(p.species, p.size, p.scenario || 'gut');
    const items = [];
    const add = (level, title, action) => items.push({ level, title, action });
    const money = n => 'NT$' + Math.round(n).toLocaleString('en-US');

    if (p.eligible === 'minor') add(3, '未滿 18 歲不能當飼主', '由法定代理人或監護人申請認養，並由他擔任飼主。');
    else if (p.eligible === 'barred') add(3, '有動物保護法第 33 條之 1 的情形', '曾棄養、把不擬續養的動物送交收容所，或因虐待等受罰的人，不能飼養應登記的犬貓，也不能認養。');
    else if (p.eligible !== 'ok') add(2, '還沒確認認養資格', '要滿 18 歲、帶身分證明文件，而且沒有棄養、送交不擬續養等動物保護法第 33 條之 1 的情形。');
    if (p.housing === 'rent' && p.consent === 'no') add(3, '房東不同意養寵物', '找可以養寵物的房子，或先到收容所當志工陪伴犬貓。');
    else if (p.housing === 'dorm' && p.consent !== 'yes') add(3, '宿舍不能確定可否飼養', '搬到可以養寵物的住處後再認養。');
    else if (p.housing === 'rent' && p.consent !== 'yes') add(2, '還沒拿到房東同意', '向房東取得書面同意，租約也寫明可以養寵物。');
    if (p.household === 'disagree') add(3, '有同住的人不同意', '全部同住人都同意之後再認養。');
    else if (p.household === 'unsure') add(2, '還沒和同住的人講好', '一起討論誰餵食、誰清潔、誰帶牠看醫生。');
    const hasBudget = Number.isFinite(p.budget), hasFund = Number.isFinite(p.fund);
    if (!hasBudget) add(2, '還沒填每月可以花多少', `犬貓日常支出平均每月 ${money(c.monthly)}。`);
    else if (p.budget < c.essentialMonthly) add(3, `每月預算 ${money(p.budget)}，低於主食、醫療和用品的平均 ${money(c.essentialMonthly)}`, '預算提高之前，先用認養以外的方式陪伴動物。');
    else if (p.budget < c.monthly) add(2, `每月預算 ${money(p.budget)}，低於平均日常支出 ${money(c.monthly)}`, `每月預算提高到 ${money(c.monthly)} 再認養。`);
    if (!hasFund) add(2, '還沒填急用金', `一次急症約 ${money(emergency.total)}（夜間急診約 ${money(emergency.night)}），先確認手上有多少。`);
    else if (p.fund < emergency.total) {
      const plan = savingPlan(emergency.total, p.fund, hasBudget ? p.budget : 0, c.monthly);
      add(2, `急用金比一次急症少 ${money(plan.gap)}`, plan.months ? `預算扣掉日常支出剩下的 ${money(plan.perMonth)} 每月存起來，約 ${plan.months} 個月補齊。` : `先存到 ${money(emergency.total)} 再認養。`);
    }
    if (p.backup !== 'yes') add(2, '還沒有接手人', '找一位出差、住院時能照顧牠的人，先帶牠去認識對方。');
    if (p.allergy === 'yes') add(2, '同住的人可能過敏', PLANS.allergy.now);
    if (p.time === 'tight') add(2, '平日陪牠的時間很少', '安排遛狗、餵食的幫手，或考慮較獨立的成貓、熟齡動物。');
    const reminders = [{ title: '申請認養前', action: '完成飼主責任教育；臺北市是線上課程至少 1 小時，其他縣市照收容所規定。' }];
    reminders.push(...(p.events || []).filter(e => e.type !== 'allergy' && e.years != null && e.years <= 1)
      .map(e => ({ title: `${whenText(e)}：${e.name}`, action: PLANS[e.type].now })));
    if (p.species === 'cat') reminders.push({ title: '貓回家前', action: '窗戶和陽台裝好防墜紗窗。' });
    if (p.age === 'young') reminders.push({ title: '回家後', action: '照獸醫師排程打完基礎疫苗；還不能絕育的，照收容所指定期限補辦。' });
    if (p.age === 'senior') reminders.push({ title: '熟齡犬貓的認養福利', action: '例如臺北市認養 7 歲以上或收容滿 1 年的犬貓，每年免費健檢 1 次；先問所在縣市有哪些。' });
    const level = items.reduce((m, x) => Math.max(m, x.level), 1);
    if (level === 1) reminders.push({ title: '想先相處看看', action: '向收容所申請代養並簽契約，最多 30 日，再決定認養。' });
    items.sort((a, b) => b.level - a.level);
    return { level, verdict: VERDICTS[level], items, reminders, cost: c, emergency };
  }

  /** 第 1 到 15 年：牠的年紀、累計日常支出、落在該年的事件 */
  function timeline(profile) {
    const c = cost(profile.species);
    const start = { young: 0, adult: 3, senior: 8 }[profile.age] ?? 3;
    return Array.from({ length: 15 }, (_, i) => {
      const year = i + 1;
      const petAge = start + i, from = SENIOR[profile.species];
      return {
        year, petAge, calendar: 2027 + i,
        senior: petAge >= from, seniorStart: petAge === from || (i === 0 && petAge > from),
        spend: c.annual * year,
        events: (profile.events || []).filter(e => {
          if (e.years == null) return false;
          const first = Math.min(15, Math.max(1, Math.ceil(e.years || 0.1)));
          return year >= first && year < first + Math.max(1, Math.ceil(e.spanYears || 0));
        }),
      };
    });
  }

  const api = { parseTime, toNumber, classify, extractEvents, extractSlots, scenario, cost, savingPlan, evaluate, timeline, whenText, PLANS, SHORT, VERDICTS, SCENARIOS, SENIOR };
  if (typeof module !== 'undefined') module.exports = api;
  root.PawCommit = api;
})(typeof window !== 'undefined' ? window : globalThis);
