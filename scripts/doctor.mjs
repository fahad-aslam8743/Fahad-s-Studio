#!/usr/bin/env node
// JARVIS Environment Diagnostic & Health Check Tool
// Usage: pnpm doctor (or node scripts/doctor.mjs)
// Exits 0 on READY / READY WITH OPTIONAL WARNINGS, exits 1 on BLOCKED.

import {runDoctorChecks} from './doctor-lib.mjs';

const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m'
};

console.log(`\n${colors.cyan}${colors.bold}═══════════════════════════════════════════════════════════════${colors.reset}`);
console.log(`${colors.cyan}${colors.bold}   IRFAN'S STUDIO — JARVIS SYSTEM DOCTOR                       ${colors.reset}`);
console.log(`${colors.cyan}${colors.bold}═══════════════════════════════════════════════════════════════${colors.reset}\n`);

const result = await runDoctorChecks({cwd: process.cwd()});

for (const line of result.lines) {
  if (line.level === 'PASS') console.log(`${colors.green}${colors.bold}✔ PASS${colors.reset} ${line.message}`);
  else if (line.level === 'WARN') console.log(`${colors.yellow}${colors.bold}⚠ WARN${colors.reset} ${line.message}`);
  else if (line.level === 'FAIL') console.log(`${colors.red}${colors.bold}✖ FAIL${colors.reset} ${line.message}`);
  else console.log(`${colors.cyan}${colors.bold}ℹ INFO${colors.reset} ${line.message}`);
}

console.log(`\n${colors.cyan}${colors.bold}═══════════════════════════════════════════════════════════════${colors.reset}`);
if (result.status === 'BLOCKED') {
  console.log(`${colors.red}${colors.bold}   STATUS: BLOCKED (${result.mandatoryFailures.length} mandatory check(s) failed)${colors.reset}`);
} else if (result.status === 'READY WITH OPTIONAL WARNINGS') {
  console.log(`${colors.yellow}${colors.bold}   STATUS: READY WITH OPTIONAL WARNINGS (${result.optionalWarnings.length} optional warning(s))${colors.reset}`);
} else {
  console.log(`${colors.green}${colors.bold}   STATUS: READY${colors.reset}`);
}
console.log(`${colors.cyan}${colors.bold}═══════════════════════════════════════════════════════════════${colors.reset}\n`);

process.exit(result.exitCode);
