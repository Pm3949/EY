// src/tools/negotiation.js
import LoanConfig from '../config/loanConfig.js';
import { calcEMI } from './emi.js';

function rateFloorForScore(cs) {
  let rf = 13.5;
  for (const [scoreStr, rate] of Object.entries(LoanConfig.RATE_FLOORS).sort((a,b)=>Number(b[0])-Number(a[0]))) {
    if (cs >= Number(scoreStr)) { rf = rate; break; }
  }
  return rf;
}

// Inverse EMI for amount cap at given rate/tenure
export function amountForEmiCapacity(emiCapacity, rate, tenure) {
  const r = rate / 12 / 100;
  const n = tenure;
  if (emiCapacity <= 0 || r <= 0 || n <= 0) return 0;
  const onePlus = Math.pow(1 + r, n);
  return emiCapacity * ((onePlus - 1) / (r * onePlus));
}

// NEW: Given EMI capacity, rate, and desired amount → minimal tenure (months) needed
export function findTenureForAmount(emiCapacity, rate, amount) {
  const r = rate / 12 / 100;
  if (emiCapacity <= 0 || r <= 0 || amount <= 0) return Infinity;
  // From EMI = P*r*(1+r)^n / ((1+r)^n - 1)  → solve for n:
  // n = - ln(1 - r*P/EMI) / ln(1+r)
  const x = 1 - (r * amount) / emiCapacity;
  if (x <= 0) return Infinity;
  const n = -Math.log(x) / Math.log(1 + r);
  return n; // months (not rounded)
}

// NEW: Build concrete alternatives around user goal
export function buildAlternatives({
  requested_amount, paa, credit_score, emi_capacity, tenure, user_goal_amount // may be same as requested_amount
}) {
  const rf = rateFloorForScore(credit_score);
  const minRate = rf + 0.5;
  const MAX_TENURE = 120;
  const MIN_TENURE = 6;

  const alts = [];

  // A) Lower amount at current tenure (fits EMI at minRate)
  const maxAtCurrentTenure = Math.floor(Math.min(
    amountForEmiCapacity(emi_capacity, minRate, tenure),
    Math.max(paa * 2, 0)
  ));
  if (maxAtCurrentTenure > 0) {
    alts.push({
      label: `Same tenure (${tenure} mo)`,
      amount: maxAtCurrentTenure,
      rate: minRate,
      tenure,
      emi: Math.round(calcEMI(maxAtCurrentTenure, minRate, tenure)),
      rationale: "Keeps EMI within capacity at lowest permissible rate."
    });
  }

  // B) Tenure required to reach target (if user asked higher than current cap)
  const target = Number(user_goal_amount || requested_amount || 0);
  if (target > 0) {
    const neededN = findTenureForAmount(emi_capacity, minRate, target);
    const neededRounded = Math.ceil(neededN);
    if (Number.isFinite(neededRounded) && neededRounded >= MIN_TENURE && neededRounded <= MAX_TENURE) {
      alts.push({
        label: `Reach ₹${Math.round(target).toLocaleString('en-IN')}`,
        amount: Math.round(target),
        rate: minRate,
        tenure: neededRounded,
        emi: Math.round(calcEMI(target, minRate, neededRounded)),
        rationale: "Increase tenure to keep EMI the same while meeting your target amount."
      });
    }
  }

  // C) Moderate tenure bump (+12 months) for more room (if helps)
  const bump = Math.min(tenure + 12, MAX_TENURE);
  if (bump !== tenure) {
    const amtAtBump = Math.floor(Math.min(
      amountForEmiCapacity(emi_capacity, minRate, bump),
      Math.max(paa * 2, 0)
    ));
    if (amtAtBump > (alts[0]?.amount || 0)) {
      alts.push({
        label: `+12 months (${bump} mo)`,
        amount: amtAtBump,
        rate: minRate,
        tenure: bump,
        emi: Math.round(calcEMI(amtAtBump, minRate, bump)),
        rationale: "A bit more tenure for a higher eligible amount within the same EMI."
      });
    }
  }

  // Remove dupes by (amount, tenure, rate)
  const key = (a) => `${a.amount}-${a.tenure}-${a.rate}`;
  const uniq = [];
  const seen = new Set();
  for (const a of alts) {
    const k = key(a);
    if (!seen.has(k)) { seen.add(k); uniq.push(a); }
  }

  return { minRate, alternatives: uniq.slice(0, 3) };
}

export function negotiate({ paa, requested_amount, credit_score, emi_capacity, tenure = 60 }) {
  const rf = rateFloorForScore(credit_score);
  const minRate = rf + 0.5;

  // Rate negotiation mode (no A/B/C) if ask ≤ PAA
  if (requested_amount && requested_amount <= paa) {
    const anchors = { min: minRate, mid: minRate + 1.0, hi: minRate + 2.0 };
    const emi_at = {
      min: Math.round(calcEMI(requested_amount, anchors.min, tenure)),
      mid: Math.round(calcEMI(requested_amount, anchors.mid, tenure)),
      hi:  Math.round(calcEMI(requested_amount, anchors.hi,  tenure))
    };
    const withinEmiAtMin = emi_capacity > 0 ? emi_at.min <= emi_capacity : true;

    return {
      case: 'rate_negotiation',
      requested_amount,
      paa,
      minRate,
      rate_window: anchors,
      emi_at,
      withinEmiAtMin,
      tenure,
      note: emi_capacity > 0 && !withinEmiAtMin
        ? 'EMI at minRate exceeds capacity; suggest lower amount or longer tenure.'
        : null,
      offers: []
    };
  }

  // amount > PAA → A/B/C (filtered by EMI capacity)
  const baseMinRate = minRate;
  const maxPossible = paa ? Math.min(requested_amount || paa, paa * 2) : (requested_amount || 0);
  let offers = [
    { option: 'A', amount: paa,                          rate: baseMinRate,         description: 'Lower amount at lowest rate' },
    { option: 'B', amount: (paa + maxPossible) / 2 || paa, rate: baseMinRate + 1.0,  description: 'Recommended - balanced option' },
    { option: 'C', amount: maxPossible,                  rate: baseMinRate + 2.5,   description: 'Maximum amount possible' }
  ];

  offers = (emi_capacity > 0)
    ? offers.filter(o => o.amount && calcEMI(o.amount, o.rate, tenure) <= emi_capacity)
    : offers;

  if (!offers.length && emi_capacity > 0) {
    const rate = baseMinRate + 1.0;
    const amountCap = amountForEmiCapacity(emi_capacity, rate, tenure);
    offers = [{
      option: 'A',
      amount: Math.max(LoanConfig.MIN_LOAN_AMOUNT, Math.round(amountCap)),
      rate,
      description: 'Amount adjusted to fit your EMI capacity'
    }];
  }

  for (const o of offers) {
    o.emi = Math.round(calcEMI(o.amount, o.rate, tenure));
    o.processing_fee = Math.round(o.amount * 0.02);
  }

  const note = (requested_amount && paa && requested_amount > paa * 2)
    ? 'Requested amount exceeds 2× PAA; showing best possible options up to that limit.'
    : null;

  return { offers, case: 'amount_rate_combo', note, minRate: baseMinRate, tenure };
}

export function evaluateCounter({ amount, rate, paa, credit_score, emi_capacity, tenure = 60 }) {
  const rf = rateFloorForScore(credit_score);
  const minRate = rf + 0.5;

  const withinAmountLimit = amount <= Math.max(paa * 2, 0);
  const emiAtAsk = calcEMI(amount, rate, tenure);
  const withinEmi = emiAtAsk <= emi_capacity;

  const feasible = (rate >= minRate) && withinAmountLimit && withinEmi;

  let suggestion = null;
  if (!feasible) {
    if (rate < minRate) {
      const emiAtMin = calcEMI(amount, minRate, tenure);
      if (emiAtMin <= emi_capacity && withinAmountLimit) {
        suggestion = { amount, rate: minRate, reason: 'min_rate' };
      } else {
        const maxAtMin = Math.min(amountForEmiCapacity(emi_capacity, minRate, tenure), paa * 2);
        suggestion = { amount: Math.floor(maxAtMin), rate: minRate, reason: 'min_rate_reduce_amount' };
      }
    } else if (!withinEmi) {
      const maxAtAskedRate = Math.min(amountForEmiCapacity(emi_capacity, rate, tenure), paa * 2);
      suggestion = { amount: Math.floor(maxAtAskedRate), rate, reason: 'emi_reduce_amount' };
    } else if (!withinAmountLimit) {
      const capped = Math.floor(paa * 2);
      suggestion = { amount: capped, rate, reason: 'cap_2x_paa' };
    }
  }

  return {
    feasible,
    minRate,
    emi_at_ask: Math.round(emiAtAsk),
    within_amount_limit: withinAmountLimit,
    within_emi_capacity: withinEmi,
    suggestion,
    tenure
  };
}
