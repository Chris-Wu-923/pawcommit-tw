// 花費與收費資料。每一筆數字都附官方或公開出處。
(function (root) {
  const DATA = {
    // 每隻每年平均日常性支出與項目比例（不含領養、購買、殯葬）
    annual: {
      dog: 30093,
      cat: 24577,
      shares: {
        dog: [['主食', 39], ['醫療與健檢', 15], ['美容', 11], ['保健食品', 8], ['用品', 6], ['公益', 6], ['保險', 4], ['寄養', 3], ['其他', 7]],
        cat: [['主食', 45], ['醫療與健檢', 17], ['保健食品', 8], ['用品', 7], ['美容', 6], ['公益', 6], ['保險', 4], ['寄養', 3], ['其他', 5]],
      },
      // 預算底線：主食、醫療與健檢、用品
      essential: ['主食', '醫療與健檢', '用品'],
      source: '台灣經濟研究院 2023 年國內寵物飼主消費調查（有效回卷 1,290 份），農業部《農政與農情》',
      url: 'https://www.moa.gov.tw/ws.php?id=2516176',
    },
    registration: {
      chip: 300,
      neutered: 500,
      intact: 1000,
      source: '寵物登記管理及營利性寵物繁殖買賣或寄養業管理收費標準；收容所認養另有減免',
      url: 'https://www.moa.gov.tw/ws.php?id=2517704',
    },
    fees: {
      source: '桃園市獸醫師公會診療費用標準（2024-03-24 版，桃園市政府動物保護處核備），收費上限，藥品與耗材另計',
      url: 'https://www.tcvma.org.tw/storage/app/media/uploaded-files/2024年桃園市獸醫診療機構收費標準0324版.pdf',
      neuterMale: 6000,
      neuterFemale: 15000,
      injectionAnesthesia: 4000,
      rabies: 300,
      dogCombo: 1000,
      catCombo: 1200,
    },
  };
  if (typeof module !== 'undefined') module.exports = DATA;
  root.PC_DATA = DATA;
})(typeof window !== 'undefined' ? window : globalThis);
