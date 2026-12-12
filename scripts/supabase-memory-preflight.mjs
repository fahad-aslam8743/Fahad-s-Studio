#!/usr/bin/env node
// Read-Only Supabase Memory Migration Preflight CLI
// Usage: node scripts/supabase-memory-preflight.mjs
// Strictly read-only: NEVER writes, deletes, or alters schema. Never prints credentials.

import path from 'node:path';
import {parseEnvFile} from './doctor-lib.mjs';
import {runMemoryMigrationPreflight} from './supabase-preflight-lib.mjs';

const cwd = process.cwd();
const rootEnv = parseEnvFile(path.resolve(cwd, '.env'));
const workerVars = parseEnvFile(path.resolve(cwd, 'services/worker/.dev.vars'));
const env = {...process.env, ...rootEnv, ...workerVars};

const report = await runMemoryMigrationPreflight({
  supabaseUrl: env.SUPABASE_URL,
  serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  configuredOwnerId: env.JARVIS_OWNER_ID
});

console.log('\n═══════════════════════════════════════════════════════════════');
console.log('   IRFAN\'S STUDIO — JARVIS SUPABASE MEMORY MIGRATION PREFLIGHT');
console.log('═══════════════════════════════════════════════════════════════\n');
console.log(`Mode:                          READ-ONLY (zero database modifications)`);
console.log(`Connected:                     ${report.connected ? 'YES' : 'NO'}`);
console.log(`Inspection method:             ${report.inspectionMethod}`);
console.log(`Complete dataset proven:       ${report.inspectionComplete ? 'YES' : 'NO (INCONCLUSIVE)'}`);
console.log(`public.memories:               ${report.memoriesTableExists ? 'PRESENT' : 'MISSING'} (inspected ${report.memoriesCount}/${report.paginationProof.memories.expectedTotal ?? '?'} rows across ${report.paginationProof.memories.pagesFetched} page(s))`);
console.log(`public.conversation_summaries: ${report.summariesTableExists ? 'PRESENT' : 'MISSING'} (inspected ${report.summariesCount}/${report.paginationProof.summaries.expectedTotal ?? '?'} rows across ${report.paginationProof.summaries.pagesFetched} page(s))`);
console.log(`Configured JARVIS_OWNER_ID:    ${report.configuredOwnerId ?? '(NOT CONFIGURED)'}`);
console.log(`REQUIRED CANONICAL OWNER ID:   ${report.requiredCanonicalOwnerId ?? '(choose explicit canonical owner ID and set JARVIS_OWNER_ID)'}`);
console.log(`Distinct legacy user_id(s):    ${report.distinctLegacyUserIds.length}${report.distinctLegacyUserIds.length ? ` [${report.distinctLegacyUserIds.join(', ')}]` : ''}`);
console.log(`Distinct existing owner_id(s): ${report.distinctExistingOwnerIds.length}${report.distinctExistingOwnerIds.length ? ` [${report.distinctExistingOwnerIds.join(', ')}]` : ''}`);
console.log(`Null ownership rows (total):   ${report.nullOwnershipCount}`);
console.log(`Initial lower(trim) dupes:     ${report.initialTrimDuplicateCount}`);
console.log(`Normalized fact_norm dupes:    ${report.normalizedDuplicateCount}`);
console.log(`RLS enabled:                   memories=${report.rlsEnabled.memories ?? 'unknown'}, summaries=${report.rlsEnabled.summaries ?? 'unknown'}`);
console.log(`Indexes discovered:            ${report.existingIndexes.length ? report.existingIndexes.join(', ') : '(run after schema_status RPC or inspect via SQL)'}`);
console.log(`Policies discovered:           ${report.existingPolicies.length ? report.existingPolicies.map(p => p.name).join(', ') : '(none reported)'}`);
console.log(`RPCs discovered:               ${report.existingRpcs.length ? report.existingRpcs.map(r => r.name).join(', ') : '(none)'}`);
console.log(`Hardened schema ready:         ${report.hardenedSchemaReady ? 'YES' : 'NO'}`);
console.log(`PREFLIGHT VERDICT:             ${report.status}`);

if (report.requiredCanonicalOwnerId) {
  console.log('\nRequired Canonical Owner Configuration (MUST match between migration and runtime):');
  console.log(`  1. Worker/Local env: JARVIS_OWNER_ID=${report.requiredCanonicalOwnerId}`);
  console.log(`  2. Migration SQL:    SET LOCAL jarvis.canonical_owner_id = '${report.requiredCanonicalOwnerId}';`);
}

if (report.blockingReasons.length) {
  console.log('\nBlocking Preflight Findings (DO NOT APPLY MIGRATION):');
  for (const r of report.blockingReasons) console.log(`  ✖ ${r}`);
}
if (report.inconclusiveReasons.length) {
  console.log('\nInconclusive Inspection Findings (DO NOT APPLY MIGRATION):');
  for (const r of report.inconclusiveReasons) console.log(`  ? ${r}`);
}
if (report.readinessFailures?.length) {
  console.log('\nSchema Readiness Gaps:');
  for (const r of report.readinessFailures) console.log(`  • ${r}`);
}

console.log('');
process.exit(report.status === 'SAFE TO APPLY' ? 0 : 1);
