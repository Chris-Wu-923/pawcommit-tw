/**
 * PawCommit TW — 台灣毛孩 15 年終身照護壓力測試與生活變動不斷鏈承諾引擎
 * 2026 法國皇家 AI for Pets（主題四：負責任的飼主 Responsible Pet Ownership）
 *
 * 決定性財務／時間／居住風險計算 + 緊急醫療衝擊測試 + 不可降級風險攔截護欄。
 * 不做投資或保險銷售推薦，僅提供飼養前透明化成本與備援檢核，從源頭降低棄養率。
 */
'use strict';

const READINESS_LEVELS = Object.freeze({
  READY: 0,
  PREPARE: 1,
  HIGH_RISK: 2,
  DEFER: 3,
});

const READINESS_LABELS = Object.freeze({
  0: '準備充足（可進入負責任領養／飼養流程）',
  1: '建議先補強儲備（3–6 個月準備期）',
  2: '高棄養風險（須先解決時間／預算／居住缺口）',
  3: '暫緩飼養（核心底線未達標，建議先採雲端助養或志工體驗）',
});

// 台灣常見犬貓基礎年化照護基準（NT$／月，涵蓋主食、驅蟲、預防針、基礎耗材、健檢攤提）
const BASE_MONTHLY_NTD = Object.freeze({
  cat: { small: 2400, medium: 2600, large: 2900 },
  dog: { small: 2800, medium: 3600, large: 4800 },
});

// 熟齡期（≥8歲）慢性病與健檢加權係數（血液檢查、腎臟／關節處方糧與用藥）
const SENIOR_COST_MULTIPLIER = 1.48;
const ANNUAL_INFLATION = 0.025;

/**
 * 1. 15 年終身照護總成本（TCO）與熟齡醫療曲線精算
 */
function calculateLifetimeCost(profile) {
  const species = profile.species === 'cat' ? 'cat' : 'dog';
  const size = ['small', 'medium', 'large'].includes(profile.size) ? profile.size : 'medium';
  const lifespanYears = Math.min(20, Math.max(8, Number(profile.lifespanYears) || (species === 'cat' ? 15 : 13)));
  const startAge = Math.min(lifespanYears - 1, Math.max(0, Number(profile.startAgeYears) || 1));
  const yearsRemaining = Math.max(1, Math.round(lifespanYears - startAge));

  const baseMonthly = BASE_MONTHLY_NTD[species][size];
  const initialSetupNtd = species === 'cat' ? 9500 : (size === 'large' ? 14000 : 11000); // 結紮、晶片、封窗／圍欄、基礎用品
  const yearlyCurve = [];
  let totalRoutineNtd = initialSetupNtd;

  for (let y = 1; y <= yearsRemaining; y++) {
    const petAge = startAge + y;
    const isSenior = petAge >= 8;
    const inflation = Math.pow(1 + ANNUAL_INFLATION, y - 1);
    const monthly = Math.round(baseMonthly * (isSenior ? SENIOR_COST_MULTIPLIER : 1.0) * inflation);
    const annual = monthly * 12;
    totalRoutineNtd += annual;
    yearlyCurve.push({
      yearIndex: y,
      petAge: Number(petAge.toFixed(1)),
      isSenior,
      monthlyNtd: monthly,
      annualNtd: annual,
    });
  }

  // 台灣急診／重大手術常見單次醫療衝擊情境（如異物阻塞、泌尿道阻塞、十字韌帶、住院）
  const acuteShockNtd = species === 'cat' ? 45000 : (size === 'large' ? 75000 : 55000);
  const seniorTotalWithShockNtd = totalRoutineNtd + acuteShockNtd;

  return {
    species,
    size,
    yearsRemaining,
    initialSetupNtd,
    firstYearMonthlyNtd: yearlyCurve[0].monthlyNtd,
    peakSeniorMonthlyNtd: yearlyCurve[yearlyCurve.length - 1].monthlyNtd,
    totalRoutineNtd,
    acuteShockNtd,
    seniorTotalWithShockNtd,
    yearlyCurve,
  };
}

/**
 * 2. 飼養前承諾與「生活變動壓力測試」（模擬收入驟降 30%、急診 5.5 萬、搬家／生育／出差）
 */
function evaluateOwnershipReadiness(profile, household) {
  const cost = calculateLifetimeCost(profile);

  const monthlySurplus = Math.max(0, Number(household.monthlyDisposableNtd) || 0);
  const emergencyFund = Math.max(0, Number(household.petEmergencyFundNtd) || 0);
  const dailyCareMins = Math.max(0, Number(household.dailyCareMins) || 0);
  const familyConsensus = Boolean(household.allHouseholdMembersAgree);
  const stableHousing = Boolean(household.housingPetAllowed);
  const hasBackupCaregiver = Boolean(household.hasBackupCaregiver);
  const incomeDropShockPct = Math.min(0.6, Math.max(0, Number(household.incomeDropShockPct) || 0.3));

  let score = 100;
  let ruleFloor = READINESS_LEVELS.READY;
  const redFlags = [];
  const warnings = [];
  const strengths = [];

  // 底線 1：同住家人／室友未達共識（台灣棄養前三大主因）
  if (!familyConsensus) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.DEFER);
    score -= 40;
    redFlags.push('同住家人／伴侶尚未完全同意飼養：未獲共識極易在初期磨合衝突時被迫送養或棄養。');
  } else {
    strengths.push('全體同住成員已建立飼養共識');
  }

  // 底線 2：居住環境未獲允許飼養
  if (!stableHousing) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.DEFER);
    score -= 40;
    redFlags.push('現居租屋／社區未取得可飼養許可：搬遷受阻為台灣棄養高風險來源。');
  } else {
    strengths.push('居住空間具備合法且穩定的飼養資格');
  }

  // 底線 3：月可支配餘額低於首年月花費
  if (monthlySurplus < cost.firstYearMonthlyNtd) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.DEFER);
    score -= 35;
    redFlags.push(
      `每月可支配餘額 NT$${monthlySurplus.toLocaleString()} 低於基本月照護成本 NT$${cost.firstYearMonthlyNtd.toLocaleString()}。`
    );
  } else {
    // 收入驟降 30% 壓力測試
    const stressedSurplus = Math.round(monthlySurplus * (1 - incomeDropShockPct));
    if (stressedSurplus < cost.peakSeniorMonthlyNtd) {
      ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.PREPARE);
      score -= 14;
      warnings.push(
        `若遭遇收入減少 ${Math.round(incomeDropShockPct * 100)}%（剩 NT$${stressedSurplus.toLocaleString()}/月），熟齡期月費（NT$${cost.peakSeniorMonthlyNtd.toLocaleString()}）將產生壓力，建議提早專戶提撥。`
      );
    } else {
      strengths.push('即使收入減少 30%，仍能完整負擔至熟齡期醫療與主食開銷');
    }
  }

  // 急診預備金壓力測試
  const shockCoverage = cost.acuteShockNtd > 0 ? emergencyFund / cost.acuteShockNtd : 1;
  if (shockCoverage < 0.5) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.HIGH_RISK);
    score -= 22;
    warnings.push(
      `毛孩緊急醫療專款僅 NT$${emergencyFund.toLocaleString()}（不足單次急診手術 NT$${cost.acuteShockNtd.toLocaleString()} 之半數），建議先累積至 NT$${cost.acuteShockNtd.toLocaleString()} 再接毛孩回家。`
    );
  } else if (shockCoverage < 1.0) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.PREPARE);
    score -= 10;
    warnings.push(`急診預備金已達 ${Math.round(shockCoverage * 100)}%，距離完全覆蓋單次急診尚差 NT$${(cost.acuteShockNtd - emergencyFund).toLocaleString()}。`);
  } else {
    strengths.push(`緊急醫療預備金 NT$${emergencyFund.toLocaleString()} 已 100% 覆蓋突發急診風險`);
  }

  // 每日時間投入底線
  const minMins = profile.species === 'dog' ? 45 : 25;
  if (dailyCareMins < minMins) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.HIGH_RISK);
    score -= 18;
    warnings.push(`每日可投入照護時間 ${dailyCareMins} 分鐘低於建議底線 ${minMins} 分鐘（餵食、清砂／散步、環境觀察）。`);
  } else {
    strengths.push(`每日投入 ${dailyCareMins} 分鐘足以維持穩定互動與健康觀察`);
  }

  // 生活變動備援人檢核（生病住院、出差、留學、服役等不斷鏈機制）
  if (!hasBackupCaregiver) {
    ruleFloor = Math.max(ruleFloor, READINESS_LEVELS.PREPARE);
    score -= 12;
    warnings.push('尚未指定緊急備援照護人（親友／合格安親寄宿），遇突發住院或出差時將出現照護斷鏈。');
  } else {
    strengths.push('已指定緊急備援照護人，降低人生變動斷鏈風險');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // 生成具體存錢與準備行動計畫
  const emergencyGap = Math.max(0, cost.acuteShockNtd - emergencyFund);
  const monthlySaveSuggestion = Math.max(1000, Math.round(Math.min(monthlySurplus * 0.4, Math.max(2000, emergencyGap / 6))));
  const monthsToReady = emergencyGap > 0 ? Math.ceil(emergencyGap / monthlySaveSuggestion) : 0;

  return {
    readinessScore: score,
    ruleFloor,
    readinessLabel: READINESS_LABELS[ruleFloor],
    redFlags,
    warnings,
    strengths,
    cost,
    emergencyGap,
    monthlySaveSuggestion,
    monthsToReady,
  };
}

/**
 * 3. 不可降級 AI 承諾安全護欄（AI 教練絕不可把暫緩建議降級為立刻購買／飼養）
 */
function applyCommitmentGuard(ruleFloor, aiLevel, aiActionPlan = []) {
  const safeRule = Math.min(READINESS_LEVELS.DEFER, Math.max(READINESS_LEVELS.READY, Number(ruleFloor) || 0));
  const safeAi = Math.min(READINESS_LEVELS.DEFER, Math.max(READINESS_LEVELS.READY, Number(aiLevel) || 0));
  const downgradeBlocked = safeAi < safeRule;
  const finalLevel = Math.max(safeRule, safeAi);
  return {
    finalLevel,
    finalLabel: READINESS_LABELS[finalLevel],
    downgradeBlocked,
    escalatedByAi: safeAi > safeRule,
    aiActionPlan: Array.isArray(aiActionPlan) ? aiActionPlan : [],
  };
}

const exportedApi = {
  READINESS_LEVELS,
  READINESS_LABELS,
  calculateLifetimeCost,
  evaluateOwnershipReadiness,
  applyCommitmentGuard,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = exportedApi;
}
if (typeof window !== 'undefined') {
  window.PawCommit = exportedApi;
}
