'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const eng = require('../src/engine.js');

test('lifetime cost computes realistic 15-year cat TCO with senior cost escalation', () => {
  const c = eng.calculateLifetimeCost({ species: 'cat', size: 'medium', lifespanYears: 15, startAgeYears: 1 });
  assert.equal(c.yearsRemaining, 14);
  assert.ok(c.peakSeniorMonthlyNtd > c.firstYearMonthlyNtd * 1.4, 'Senior monthly cost should reflect >=1.4x rise');
  assert.ok(c.totalRoutineNtd >= 450000 && c.totalRoutineNtd <= 950000, `Unexpected TCO: ${c.totalRoutineNtd}`);
  assert.equal(c.acuteShockNtd, 45000);
});

test('large dog TCO and acute medical shock exceed small cat', () => {
  const dog = eng.calculateLifetimeCost({ species: 'dog', size: 'large', lifespanYears: 13, startAgeYears: 1 });
  const cat = eng.calculateLifetimeCost({ species: 'cat', size: 'small', lifespanYears: 13, startAgeYears: 1 });
  assert.ok(dog.totalRoutineNtd > cat.totalRoutineNtd * 1.6);
  assert.ok(dog.acuteShockNtd > cat.acuteShockNtd);
});

test('missing household consensus triggers DEFER red flag', () => {
  const res = eng.evaluateOwnershipReadiness(
    { species: 'cat', size: 'small' },
    {
      monthlyDisposableNtd: 12000,
      petEmergencyFundNtd: 60000,
      dailyCareMins: 40,
      allHouseholdMembersAgree: false,
      housingPetAllowed: true,
      hasBackupCaregiver: true,
    }
  );
  assert.equal(res.ruleFloor, eng.READINESS_LEVELS.DEFER);
  assert.ok(res.redFlags.some((f) => f.includes('同住家人')));
});

test('insufficient emergency fund flags HIGH_RISK and calculates monthsToReady', () => {
  const res = eng.evaluateOwnershipReadiness(
    { species: 'dog', size: 'medium' },
    {
      monthlyDisposableNtd: 8000,
      petEmergencyFundNtd: 10000,
      dailyCareMins: 60,
      allHouseholdMembersAgree: true,
      housingPetAllowed: true,
      hasBackupCaregiver: true,
    }
  );
  assert.equal(res.ruleFloor, eng.READINESS_LEVELS.HIGH_RISK);
  assert.equal(res.emergencyGap, 45000);
  assert.ok(res.monthsToReady > 0);
});

test('well-prepared household passes READY with high score', () => {
  const res = eng.evaluateOwnershipReadiness(
    { species: 'cat', size: 'medium' },
    {
      monthlyDisposableNtd: 15000,
      petEmergencyFundNtd: 80000,
      dailyCareMins: 45,
      allHouseholdMembersAgree: true,
      housingPetAllowed: true,
      hasBackupCaregiver: true,
    }
  );
  assert.equal(res.ruleFloor, eng.READINESS_LEVELS.READY);
  assert.equal(res.readinessScore, 100);
  assert.equal(res.monthsToReady, 0);
});

test('commitment safety guard blocks AI from downgrading DEFER to READY', () => {
  const g = eng.applyCommitmentGuard(eng.READINESS_LEVELS.DEFER, eng.READINESS_LEVELS.READY, ['Go adopt today!']);
  assert.equal(g.finalLevel, eng.READINESS_LEVELS.DEFER);
  assert.equal(g.downgradeBlocked, true);
  assert.equal(g.escalatedByAi, false);
});
