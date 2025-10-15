// src/tools/paa.js
import LoanConfig from '../config/loanConfig.js';

const getFOIR = (salary) => {
  for (const [thresh, foir] of LoanConfig.FOIR_THRESHOLDS) {
    if (salary <= thresh) return foir;
  }
  return 0.7;
};

/**
 * calcPAA(profile, tenureMonths?)
 * Uses formula: P = EMI * ( ( (1+r)^n - 1 ) / ( r * (1+r)^n ) )
 * - EMI: affordable monthly payment from FOIR (salary * foir - existing_emis)
 * - r: monthly rate (defaults to 12% / 12, override via LoanConfig.ANNUAL_RATE)
 * - n: tenure months (clamped 6–120)
 */
export function calcPAA(profile, tenureMonths = 12) {
  const salary = Number(profile.monthly_salary || 0);
  const cs = Number(profile.credit_score || 750);
  const emis = Number(profile.existing_emis || 0);
  const emp = profile.employment_status || '';

  const foir = getFOIR(salary);
  const emiCap = (salary * foir) - emis; // EMI (affordable)
  const n = Math.max(6, Math.min(120, Number(tenureMonths) || 12));

  // Monthly rate r (allow override from config; fallback 12% p.a.)
  const annualRate = typeof LoanConfig.ANNUAL_RATE === 'number' ? LoanConfig.ANNUAL_RATE : 0.12; // 12% per year
  const r = annualRate / 12;

  let paa = 0;
  if (emiCap > 0 && r > 0 && n > 0) {
    // P = EMI * ( ((1+r)^n - 1) / ( r * (1+r)^n ) )
    const onePlusRToN = Math.pow(1 + r, n);
    const numerator = onePlusRToN - 1;
    const denominator = r * onePlusRToN;
    paa = emiCap * (numerator / denominator);
  }

  // Credit-score multipliers
  if (cs >= 780) paa *= 1.2;
  else if (cs >= 750) paa *= 1.1;
  else if (cs < 730) paa *= 0.9;

  // Caps by employment & salary segment
  let cap;
  if (emp === 'Salaried') {
    cap = salary >= 50000 ? LoanConfig.MAX_LOAN_SALARIED_SUPER_CAT_A : LoanConfig.MAX_LOAN_CAT_A;
  } else {
    cap = LoanConfig.MAX_LOAN_LOW_INCOME;
  }
  paa = Math.min(Math.max(paa, 0), cap);

  return {
    paa: Math.round(paa),
    emi_capacity: Math.round(emiCap),
    foir,
    tenure_months: n
  };
}
