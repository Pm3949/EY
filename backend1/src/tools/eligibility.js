// src/tools/eligibility.js
import LoanConfig from '../config/loanConfig.js';

export function checkEligibility(profile) {
  const reasons = [];
  let eligible = true;
  const age = profile.age || 0;
  const emp = (profile.employment_status || '').trim();

  if (emp === 'Salaried') {
    if (!(LoanConfig.MIN_AGE_SALARIED <= age && age <= LoanConfig.MAX_AGE_SALARIED)) {
      reasons.push(`Age must be between ${LoanConfig.MIN_AGE_SALARIED} and ${LoanConfig.MAX_AGE_SALARIED} for salaried`);
      eligible = false;
    }
  } else if (emp === 'Self-Employed') {
    if (!(LoanConfig.MIN_AGE_SELF_EMPLOYED <= age && age <= LoanConfig.MAX_AGE)) {
      reasons.push(`Age must be between ${LoanConfig.MIN_AGE_SELF_EMPLOYED} and ${LoanConfig.MAX_AGE} for self-employed`);
      eligible = false;
    }
  } else {
    reasons.push('Employment status must be Salaried or Self-Employed');
    eligible = false;
  }

  const salary = Number(profile.monthly_salary || 0);
  if (emp === 'Salaried' && salary > 0 && salary < LoanConfig.MIN_SALARY_SUPER_CAT) {
    reasons.push(`Minimum salary requirement is ₹${LoanConfig.MIN_SALARY_SUPER_CAT}`);
    eligible = false;
  }

  const cs = Number(profile.credit_score || 0);
  if (cs > 0 && cs < LoanConfig.MIN_CREDIT_SCORE) {
    reasons.push(`Credit score must be at least ${LoanConfig.MIN_CREDIT_SCORE}`);
    eligible = false;
  }

  return { eligible, reasons, message: eligible ? 'Eligible for loan' : reasons.join('; ') };
}
