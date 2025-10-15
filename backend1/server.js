// // server.js
// // Minimal Node/Express backend that mirrors your Python chatbot flow (deterministic tools)

// const fs = require('fs');
// const path = require('path');
// const express = require('express');
// const cors = require('cors');

// const app = express();
// app.use(cors());
// app.use(express.json());

// // -------- Config (equivalent to LoanConfig) ----------
// const LoanConfig = {
//   MIN_LOAN_AMOUNT: 75000,
//   MAX_LOAN_SALARIED_SUPER_CAT_A: 3500000,
//   MAX_LOAN_CAT_A: 2500000,
//   MAX_LOAN_LOW_INCOME: 300000,
//   MIN_SALARY_SUPER_CAT: 15000,
//   MIN_AGE: 18,
//   MAX_AGE: 65,
//   MIN_AGE_SALARIED: 21,
//   MAX_AGE_SALARIED: 60,
//   MIN_AGE_SELF_EMPLOYED: 25,
//   MIN_CREDIT_SCORE: 700,
//   RATE_FLOORS: { 780: 10.0, 750: 11.5, 730: 13.0, 700: 13.5 },
//   FOIR_THRESHOLDS: [
//     [25000, 0.50],
//     [50000, 0.60],
//     [75000, 0.65],
//     [Infinity, 0.70]
//   ],
// };

// // ---------- Helpers / “tools” (deterministic) -----------
// const calcAge = (dobStr) => {
//   const [y, m, d] = dobStr.split('-').map(Number);
//   const dob = new Date(y, m - 1, d);
//   const today = new Date();
//   let age = today.getFullYear() - dob.getFullYear();
//   const beforeBirthday = (today.getMonth() < dob.getMonth()) ||
//     (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate());
//   if (beforeBirthday) age -= 1;
//   return age;
// };

// const getFOIR = (salary) => {
//   for (const [thresh, foir] of LoanConfig.FOIR_THRESHOLDS) {
//     if (salary <= thresh) return foir;
//   }
//   return 0.7;
// };

// const validate = (type, value) => {
//   const v = String(value ?? '').trim();
//   if (type === 'mobile') {
//     return /^[6-9]\d{9}$/.test(v)
//       ? { valid: true, value: v }
//       : { valid: false, message: 'Invalid mobile number. Must be 10 digits starting with 6-9' };
//   }
//   if (type === 'name') {
//     return /^[a-zA-Z][a-zA-Z\s'\-]+$/.test(v)
//       ? { valid: true, value: v }
//       : { valid: false, message: 'Name must contain only letters, spaces, hyphen or apostrophe' };
//   }
//   if (type === 'dob') {
//     const ok = /^\d{4}-\d{2}-\d{2}$/.test(v);
//     if (!ok) return { valid: false, message: 'Invalid date format. Use YYYY-MM-DD' };
//     const age = calcAge(v);
//     return { valid: true, value: v, age };
//   }
//   if (type === 'employment_status') {
//     const s = v.toLowerCase();
//     if (['salaried', 'salary', 'employee'].includes(s)) return { valid: true, value: 'Salaried' };
//     if (['self-employed', 'self employed', 'business', 'owner', 'entrepreneur'].includes(s)) return { valid: true, value: 'Self-Employed' };
//     return { valid: false, message: "Please choose 'Salaried' or 'Self-Employed'." };
//   }
//   if (type === 'existing_emis') {
//     const s = v.toLowerCase();
//     if (['no', 'none', '0', 'zero', 'nil'].includes(s)) return { valid: true, value: 0.0 };
//     const m = s.replace(/,/g, '').match(/\d+\.?\d*/);
//     if (m) return { valid: true, value: parseFloat(m[0]) };
//     return { valid: false, message: "Provide a valid number for existing EMIs, or say 'no'." };
//   }
//   if (type === 'monthly_salary' || type === 'annual_turnover') {
//     let mult = 1;
//     const s = v.toLowerCase().replace(/,/g, '');
//     if (s.includes('cr') || s.includes('crore')) mult = 1e7;
//     else if (s.includes('lakh') || /(^|\d)l($|[^a-z])/.test(s)) mult = 1e5;
//     else if (s.includes('k')) mult = 1e3;
//     const m = s.match(/\d+\.?\d*/);
//     if (m) {
//       const amount = parseFloat(m[0]) * mult;
//       if (amount >= 0) return { valid: true, value: amount };
//     }
//     return { valid: false, message: 'Please enter a valid positive number.' };
//   }
//   return { valid: false, message: `Unknown validation type: ${type}` };
// };

// const checkEligibility = (profile) => {
//   const reasons = [];
//   let eligible = true;
//   const age = profile.age || 0;
//   const emp = (profile.employment_status || '').trim();

//   if (emp === 'Salaried') {
//     if (!(LoanConfig.MIN_AGE_SALARIED <= age && age <= LoanConfig.MAX_AGE_SALARIED)) {
//       reasons.push(`Age must be between ${LoanConfig.MIN_AGE_SALARIED} and ${LoanConfig.MAX_AGE_SALARIED} for salaried`);
//       eligible = false;
//     }
//   } else if (emp === 'Self-Employed') {
//     if (!(LoanConfig.MIN_AGE_SELF_EMPLOYED <= age && age <= LoanConfig.MAX_AGE)) {
//       reasons.push(`Age must be between ${LoanConfig.MIN_AGE_SELF_EMPLOYED} and ${LoanConfig.MAX_AGE} for self-employed`);
//       eligible = false;
//     }
//   } else {
//     reasons.push('Employment status must be Salaried or Self-Employed');
//     eligible = false;
//   }

//   const salary = Number(profile.monthly_salary || 0);
//   if (emp === 'Salaried' && salary > 0 && salary < LoanConfig.MIN_SALARY_SUPER_CAT) {
//     reasons.push(`Minimum salary requirement is ₹${LoanConfig.MIN_SALARY_SUPER_CAT}`);
//     eligible = false;
//   }

//   const cs = Number(profile.credit_score || 0);
//   if (cs > 0 && cs < LoanConfig.MIN_CREDIT_SCORE) {
//     reasons.push(`Credit score must be at least ${LoanConfig.MIN_CREDIT_SCORE}`);
//     eligible = false;
//   }

//   return { eligible, reasons, message: eligible ? 'Eligible for loan' : reasons.join('; ') };
// };

// const calcPAA = (profile) => {
//   const salary = Number(profile.monthly_salary || 0);
//   const cs = Number(profile.credit_score || 750);
//   const emis = Number(profile.existing_emis || 0);
//   const emp = profile.employment_status || '';
//   const foir = getFOIR(salary);
//   const emiCap = (salary * foir) - emis;
//   const r = 0.12 / 12; // 12%/year
//   const n = 60; // 60 months horizon
//   const paaRaw = emiCap > 0 ? emiCap * ((1 - Math.pow(1 + r, -n)) / r) : 0;

//   let paa = paaRaw;
//   if (cs >= 780) paa *= 1.2;
//   else if (cs >= 750) paa *= 1.1;
//   else if (cs < 730) paa *= 0.9;

//   let cap;
//   if (emp === 'Salaried') cap = salary >= 50000 ? LoanConfig.MAX_LOAN_SALARIED_SUPER_CAT_A : LoanConfig.MAX_LOAN_CAT_A;
//   else cap = LoanConfig.MAX_LOAN_LOW_INCOME;

//   paa = Math.min(Math.max(paa, 0), cap);
//   return { paa: Math.round(paa * 100) / 100, emi_capacity: Math.round(emiCap * 100) / 100, foir };
// };

// const calcEMI = (amount, rate, tenure = 60) => {
//   const r = rate / 12 / 100;
//   return amount * r * Math.pow(1 + r, tenure) / (Math.pow(1 + r, tenure) - 1);
// };

// const negotiate = ({ paa, requested_amount, credit_score, emi_capacity }) => {
//   // pick rate floor
//   let rateFloor = 13.5;
//   for (const [score, rate] of Object.entries(LoanConfig.RATE_FLOORS).sort((a,b)=>Number(b[0])-Number(a[0]))) {
//     if (credit_score >= Number(score)) { rateFloor = rate; break; }
//   }

//   let offers = [];
//   let caseType = 'amount_rate_combo';

//   if (requested_amount && requested_amount <= paa) {
//     offers = [
//       { option: 'A', amount: requested_amount, rate: rateFloor + 2.5, description: 'Standard offer - commit today for better rate' },
//       { option: 'B', amount: requested_amount, rate: rateFloor + 1.0, description: 'Recommended - best rate with instant approval' },
//       { option: 'C', amount: requested_amount, rate: rateFloor + 0.5, description: 'Best available rate with e-mandate' }
//     ];
//     caseType = 'rate_only';
//   } else {
//     const maxPossible = paa ? Math.min(requested_amount || paa, paa * 2) : (requested_amount || 0);
//     const base = [
//       { option: 'A', amount: paa, rate: rateFloor + 0.5, description: 'Lower amount at lowest rate' },
//       { option: 'B', amount: (paa + maxPossible) / 2 || paa, rate: rateFloor + 1.5, description: 'Recommended - balanced option' },
//       { option: 'C', amount: maxPossible, rate: rateFloor + 3.0, description: 'Maximum amount possible' }
//     ];
//     offers = (emi_capacity > 0)
//       ? base.filter(o => o.amount && calcEMI(o.amount, o.rate) <= emi_capacity)
//       : base;

//     if (offers.length === 0 && emi_capacity > 0) {
//       const rate = rateFloor + 2.0;
//       const r = rate / 12 / 100, n = 60;
//       const amountCap = emi_capacity * (Math.pow(1 + r, n) - 1) / (r * Math.pow(1 + r, n));
//       offers = [{
//         option: 'A',
//         amount: Math.max(LoanConfig.MIN_LOAN_AMOUNT, Math.round(amountCap * 100) / 100),
//         rate,
//         description: 'Amount adjusted to fit your EMI capacity'
//       }];
//     }
//   }

//   for (const o of offers) {
//     o.emi = Math.round(calcEMI(o.amount, o.rate) * 100) / 100;
//     o.processing_fee = Math.round(o.amount * 0.02 * 100) / 100;
//   }

//   const note = (requested_amount && paa && requested_amount > paa * 2)
//     ? 'Requested amount exceeds 2× PAA; showing best possible options up to that limit.'
//     : null;

//   return { offers, case: caseType, note, message: `Generated ${offers.length} loan offers` };
// };

// // ---------- Simple “database verification” ----------
// const dbPath = path.join(__dirname, 'database.json');
// const verifyMobile = (mobile) => {
//   try {
//     const customers = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
//     return customers.find(c => String(c.mobile) === String(mobile)) || null;
//   } catch {
//     return null;
//   }
// };

// // ---------- Session + State (in-memory) ----------
// const sessions = {}; // session_id -> {current_stage, profile}

// const FIELD_QUESTIONS = {
//   full_name: "Great! To get started, what is your full name?",
//   dob: "Thank you. What is your date of birth in YYYY-MM-DD format?",
//   employment_status: "Perfect. Are you Salaried or Self-Employed?",
//   monthly_salary: "Understood. What is your net monthly salary?",
//   annual_turnover: "Understood. What is your annual business turnover?",
//   existing_emis: "And finally, do you have any existing monthly EMIs? If so, what is the total amount? (Enter '0' or 'no' if none)."
// };

// const getNextField = (p) => {
//   if (p.mobile == null) return 'mobile';
//   if (p.full_name == null) return 'full_name';
//   if (p.dob == null) return 'dob';
//   if (p.employment_status == null) return 'employment_status';
//   if (p.employment_status) {
//     if ((p.employment_status || '').toLowerCase() === 'salaried' && p.monthly_salary == null) return 'monthly_salary';
//     if ((p.employment_status || '').toLowerCase() !== 'salaried' && p.annual_turnover == null) return 'annual_turnover';
//   }
//   if (p.existing_emis == null) return 'existing_emis';
//   return 'collection_complete';
// };

// // ---------- Chat route ----------
// app.post('/api/chat', (req, res) => {
//   const { session_id = 'default', message = '' } = req.body || {};
//   if (!sessions[session_id]) {
//     sessions[session_id] = {
//       current_stage: 'language',
//       profile: { consent_given: false, language: 'English', existing_emis: 0 }
//     };
//   }
//   const s = sessions[session_id];
//   const p = s.profile;
//   const text = String(message || '').trim();

//   const reply = (responseText) =>
//     res.json({ response: responseText, stage: s.current_stage, profile: p });

//   // Handlers per stage (no LLM; deterministic)
//   if (s.current_stage === 'language') {
//     const low = text.toLowerCase();
//     if (/(english|hindi|gujarati)/.test(low)) {
//       p.language = /hindi/.test(low) ? 'Hindi' : /gujarati/.test(low) ? 'Gujarati' : 'English';
//       s.current_stage = 'consent';
//       return reply(`Great! I'll communicate in ${p.language}.\n\nWelcome to Tata Capital. To proceed, I need your consent to contact you, check your credit score, and process documents. Do you agree?`);
//     }
//     return reply('Which language do you want to communicate in? Options: English / Hindi / Gujarati');
//   }

//   if (s.current_stage === 'consent') {
//     const low = text.toLowerCase();
//     if (/(^|\b)(yes|agree|ok|sure|consent|y)\b/.test(low)) {
//       p.consent_given = true;
//       s.current_stage = 'data_collection';
//       return reply('Thank you for your consent! Please enter your 10-digit mobile number to begin.');
//     }
//     if (/(^|\b)(no|don\'t|disagree|n)\b/.test(low)) {
//       s.current_stage = 'complete';
//       return reply('I understand. Thank you for your time. Have a great day!');
//     }
//     return reply("Please reply with 'Yes' or 'No' to continue.");
//   }

//   if (s.current_stage === 'data_collection') {
//     const field = getNextField(p);
//     const VAL_MAP = {
//       mobile: 'mobile',
//       full_name: 'name',
//       dob: 'dob',
//       employment_status: 'employment_status',
//       monthly_salary: 'monthly_salary',
//       annual_turnover: 'annual_turnover',
//       existing_emis: 'existing_emis',
//     };
//     const resVal = validate(VAL_MAP[field], text);
//     if (!resVal.valid) return reply(resVal.message);
//     p[field] = resVal.value;
//     if (resVal.age != null) p.age = resVal.age;

//     if (field === 'mobile') {
//       // Verify db
//       const found = verifyMobile(p.mobile);
//       if (found) {
//         Object.assign(p, found);
//         s.current_stage = 'eligibility';
//         // Auto-continue into eligibility:
//         // fall-through below
//       } else {
//         return reply(FIELD_QUESTIONS['full_name']);
//       }
//     }

//     const nextField = getNextField(p);
//     if (nextField === 'collection_complete') {
//       if (!p.credit_score) p.credit_score = 750;
//       s.current_stage = 'eligibility';
//       // Auto-continue
//     } else if (field !== 'mobile') {
//       return reply(FIELD_QUESTIONS[nextField]);
//     }
//   }

//   if (s.current_stage === 'eligibility') {
//     const elig = checkEligibility(p);
//     if (!elig.eligible) {
//       s.current_stage = 'complete';
//       const reasons = elig.reasons?.length ? `\n\nReasons:\n- ${elig.reasons.join('\n- ')}` : '';
//       return reply(`Based on your details, you're not eligible right now.${reasons}`);
//     }
//     const { paa, emi_capacity, foir } = calcPAA(p);
//     p.paa = paa;
//     s.current_stage = 'negotiation';
//     return reply(
//       `🎉 Congratulations — you're eligible for a personal loan!\n` +
//       (paa ? `Pre-approved up to **₹${Math.round(paa).toLocaleString('en-IN')}**.\n` : '') +
//       (typeof foir === 'number' ? `(FOIR: ${(foir * 100).toFixed(0)}%, EMI capacity: ₹${Math.round(emi_capacity).toLocaleString('en-IN')})` : '') +
//       `\n\nWhat loan amount would you like to apply for?`
//     );
//   }

//   if (s.current_stage === 'negotiation') {
//     // parse requested
//     const num = text.replace(/,/g, '').match(/\d+\.?\d*/);
//     if (num) p.loan_amount_requested = parseFloat(num[0]);

//     // recompute emi capacity from PAA calc
//     const { emi_capacity } = calcPAA(p);
//     const data = negotiate({
//       paa: Number(p.paa || 0),
//       requested_amount: Number(p.loan_amount_requested || 0),
//       credit_score: Number(p.credit_score || 750),
//       emi_capacity: Number(emi_capacity || 0),
//     });

//     if (!data.offers.length) return reply("I couldn't find a feasible offer with the current details. Try a lower amount.");

//     const lines = ["Here are your loan options:"];
//     for (const o of data.offers) {
//       const amt = `₹${Math.round(o.amount).toLocaleString('en-IN')}`;
//       const emi = `₹${Math.round(o.emi).toLocaleString('en-IN')}`;
//       const pf  = `₹${Math.round(o.processing_fee).toLocaleString('en-IN')}`;
//       lines.push(`**Option ${o.option}** — ${amt} @ ${o.rate}% • EMI ${emi} • PF ${pf}\n_${o.description}_`);
//     }
//     if (data.note) lines.push(`\n⚠️ ${data.note}`);

//     if (/\b(confirm|accept|option|go with|choose)\b/i.test(text)) {
//       s.current_stage = 'sanction';
//       return reply(lines.join('\n\n') + "\n\n✅ Excellent! Preparing your sanction letter...");
//     }
//     return reply(lines.join('\n\n') + `\n\nReply with the amount you want or say “accept Option B”.`);
//   }

//   if (s.current_stage === 'sanction') {
//     s.current_stage = 'complete';
//     return reply('🎉 LOAN APPROVED! Your sanction letter has been sent to your registered mobile number. Thank you for choosing Tata Capital! 🙏');
//   }

//   // complete
//   return reply('Your application is complete. Start a new session to begin again.');
// });

// // Reset route
// app.post('/api/reset', (req, res) => {
//   const { session_id = 'default' } = req.body || {};
//   delete sessions[session_id];
//   res.json({ message: 'Session reset successfully' });
// });

// // Start
// const PORT = process.env.PORT || 5000;
// app.listen(PORT, () => console.log(`Node backend running on :${PORT}`));


// server.js
// server.js
// server.js
import 'dotenv/config';
import app from './src/app.js';

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Node backend running on :${PORT}`));
