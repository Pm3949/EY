// src/tools/validation.js
function calcAge(dobStr) {
  const [y, m, d] = dobStr.split('-').map(Number);
  const dob = new Date(y, m - 1, d);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const beforeBirthday =
    today.getMonth() < dob.getMonth() ||
    (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate());
  if (beforeBirthday) age -= 1;
  return age;
}

export default function validate(type, value) {
  const v = String(value ?? '').trim();
  if (type === 'mobile') {
    return /^[6-9]\d{9}$/.test(v)
      ? { valid: true, value: v }
      : { valid: false, message: 'Invalid mobile number. Must be 10 digits starting with 6-9' };
  }
  if (type === 'name') {
    return /^[a-zA-Z][a-zA-Z\s'\-]+$/.test(v)
      ? { valid: true, value: v }
      : { valid: false, message: 'Name must contain only letters, spaces, hyphen or apostrophe' };
  }
  if (type === 'dob') {
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(v);
    if (!ok) return { valid: false, message: 'Invalid date format. Use YYYY-MM-DD' };
    const age = calcAge(v);
    return { valid: true, value: v, age };
  }
  if (type === 'employment_status') {
    const s = v.toLowerCase();
    if (['salaried', 'salary', 'employee'].includes(s)) return { valid: true, value: 'Salaried' };
    if (['self-employed', 'self employed', 'business', 'owner', 'entrepreneur'].includes(s)) return { valid: true, value: 'Self-Employed' };
    return { valid: false, message: "Please choose 'Salaried' or 'Self-Employed'." };
  }
  if (type === 'existing_emis') {
    const s = v.toLowerCase();
    if (['no', 'none', '0', 'zero', 'nil'].includes(s)) return { valid: true, value: 0.0 };
    const m = s.replace(/,/g, '').match(/\d+\.?\d*/);
    if (m) return { valid: true, value: parseFloat(m[0]) };
    return { valid: false, message: "Provide a valid number for existing EMIs, or say 'no'." };
  }
  if (type === 'monthly_salary' || type === 'annual_turnover') {
    let mult = 1;
    const s = v.toLowerCase().replace(/,/g, '');
    if (s.includes('cr') || s.includes('crore')) mult = 1e7;
    else if (s.includes('lakh') || /(^|\d)l($|[^a-z])/.test(s)) mult = 1e5;
    else if (s.includes('k')) mult = 1e3;
    const m = s.match(/\d+\.?\d*/);
    if (m) {
      const amount = parseFloat(m[0]) * mult;
      if (amount >= 0) return { valid: true, value: amount };
    }
    return { valid: false, message: 'Please enter a valid positive number.' };
  }
  return { valid: false, message: `Unknown validation type: ${type}` };
};
