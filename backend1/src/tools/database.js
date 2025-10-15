// src/tools/database.js
import fs from 'fs';
import path from 'path';

const dbPath = path.join(process.cwd(), 'database.json');

export default function verifyMobile(mobile) {
  try {
    const customers = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));
    return customers.find(c => String(c.mobile) === String(mobile)) || null;
  } catch {
    return null;
  }
}
