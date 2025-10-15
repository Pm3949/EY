// src/tools/emi.js
export function calcEMI(amount, rate, tenure = 60) {
  const r = rate / 12 / 100;
  return amount * r * Math.pow(1 + r, tenure) / (Math.pow(1 + r, tenure) - 1);
}
