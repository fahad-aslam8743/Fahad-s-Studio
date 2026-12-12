// Read-Only Supabase Memory Migration Preflight & Doctor Database Readiness Library
// Strictly read-only (never inserts, updates, deletes, or alters schema).
// Never prints or returns database secrets or service-role keys.

export function normalizeMemoryFact(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeTrimFact(value) {
  return String(value || '').trim().toLowerCase();
}

function isPlaceholderOwner(value) {
  const s = String(value || '').trim();
  if (!s) return true;
  return /^(?:your[_-]|replace[_-]|changeme|example|placeholder|xxx+|todo|<.+>)/i.test(s);
}

function buildHeaders(serviceRoleKey, extra = {}) {
  return {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    ...extra
  };
}

export function parseContentRange(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') return null;
  const trimmed = headerValue.trim();
  const emptyMatch = /^\*\/(\d+)$/.exec(trimmed);
  if (emptyMatch) {
    return {start: null, end: null, total: Number(emptyMatch[1])};
  }
  const rangeMatch = /^(\d+)-(\d+)\/(\d+|\*)$/.exec(trimmed);
  if (rangeMatch) {
    return {
      start: Number(rangeMatch[1]),
      end: Number(rangeMatch[2]),
      total: rangeMatch[3] === '*' ? null : Number(rangeMatch[3])
    };
  }
  return null;
}

export async function fetchAllTableRowsPaginated({
  base,
  table,
  select,
  serviceRoleKey,
  fetchImpl = globalThis.fetch,
  pageSize = 500,
  maxPages = 1000
}) {
  const safePageSize = Math.max(1, Math.min(1000, Number(pageSize) || 500));
  const safeMaxPages = Math.max(1, Number(maxPages) || 1000);
  const rows = [];
  const seenIds = new Set();
  let offset = 0;
  let pagesFetched = 0;
  let expectedTotal = null;

  for (let page = 0; page < safeMaxPages; page++) {
    const params = new URLSearchParams({
      select,
      order: 'id.asc',
      limit: String(safePageSize),
      offset: String(offset)
    });
    const url = `${base}/rest/v1/${table}?${params.toString()}`;

    let res;
    try {
      res = await fetchImpl(url, {
        method: 'GET',
        headers: buildHeaders(serviceRoleKey, {Prefer: 'count=exact'}),
        signal: AbortSignal.timeout(10000)
      });
    } catch (err) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `Network/timeout error while paginating public.${table} at offset ${offset}: ${err?.message || err}`
      };
    }

    pagesFetched++;

    if (res.status === 404 && page === 0) {
      return {
        table,
        exists: false,
        complete: true,
        rows: [],
        pagesFetched,
        expectedTotal: 0,
        reason: null
      };
    }

    // HTTP 416 Range Not Satisfiable can occur on an empty table or exact-boundary trailing probe
    if (res.status === 416) {
      const range = parseContentRange(res.headers?.get?.('content-range'));
      if (range && range.total !== null && rows.length === range.total) {
        return {
          table,
          exists: true,
          complete: true,
          rows,
          pagesFetched,
          expectedTotal: range.total,
          reason: null
        };
      }
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal: range?.total ?? expectedTotal,
        reason: `Unexpected HTTP 416 while paginating public.${table} at offset ${offset} (inspected ${rows.length} rows)`
      };
    }

    if (!res.ok) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `HTTP ${res.status} while paginating public.${table} at offset ${offset}`
      };
    }

    const rangeHeader = res.headers?.get?.('content-range') || null;
    const range = parseContentRange(rangeHeader);
    if (!range || range.total === null) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `PostgREST did not return an exact Content-Range total for public.${table} (received: ${rangeHeader ?? 'none'}); complete inspection cannot be proven`
      };
    }

    if (expectedTotal === null) {
      expectedTotal = range.total;
    } else if (expectedTotal !== range.total) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal: range.total,
        reason: `Row count of public.${table} changed during inspection (${expectedTotal} -> ${range.total}); re-run preflight during a quiet window`
      };
    }

    let pageRows;
    try {
      pageRows = await res.json();
    } catch {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `Malformed JSON response while paginating public.${table} at offset ${offset}`
      };
    }

    if (!Array.isArray(pageRows)) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `Expected JSON array while paginating public.${table} at offset ${offset}`
      };
    }

    if (pageRows.length === 0) {
      if (rows.length === expectedTotal) {
        return {
          table,
          exists: true,
          complete: true,
          rows,
          pagesFetched,
          expectedTotal,
          reason: null
        };
      }
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `Pagination for public.${table} returned 0 rows after ${rows.length} of ${expectedTotal} expected rows`
      };
    }

    if (range.start !== null && range.end !== null) {
      const advertisedCount = range.end - range.start + 1;
      if (advertisedCount !== pageRows.length) {
        return {
          table,
          exists: true,
          complete: false,
          rows,
          pagesFetched,
          expectedTotal,
          reason: `Content-Range span (${range.start}-${range.end}) did not match returned row count (${pageRows.length}) on public.${table}`
        };
      }
    }

    for (const row of pageRows) {
      if (row && row.id !== undefined && row.id !== null) {
        const key = String(row.id);
        if (seenIds.has(key)) {
          return {
            table,
            exists: true,
            complete: false,
            rows,
            pagesFetched,
            expectedTotal,
            reason: `Duplicate row id detected across pages on public.${table}; dataset may be mutating concurrently`
          };
        }
        seenIds.add(key);
      }
      rows.push(row);
    }

    offset += pageRows.length;

    if (rows.length > expectedTotal) {
      return {
        table,
        exists: true,
        complete: false,
        rows,
        pagesFetched,
        expectedTotal,
        reason: `Inspected row count (${rows.length}) exceeded Content-Range total (${expectedTotal}) on public.${table}`
      };
    }

    if (rows.length === expectedTotal) {
      return {
        table,
        exists: true,
        complete: true,
        rows,
        pagesFetched,
        expectedTotal,
        reason: null
      };
    }
  }

  return {
    table,
    exists: true,
    complete: false,
    rows,
    pagesFetched,
    expectedTotal,
    reason: `Reached pagination safety ceiling (${safeMaxPages} pages, ${rows.length}/${expectedTotal ?? '?'} rows) on public.${table}; complete inspection not proven`
  };
}

function parseOpenApiSchema(spec) {
  const paths = spec?.paths || {};
  const definitions = spec?.definitions || {};
  const rpcMeta = (name) => {
    const p = paths[`/rpc/${name}`];
    if (!p) return null;
    const post = p.post || {};
    const bodyParam = (post.parameters || []).find(param => param.in === 'body');
    const props = bodyParam?.schema?.properties ? Object.keys(bodyParam.schema.properties) : [];
    return {exists: true, params: props};
  };

  return {
    hasMemoriesTable: Boolean(paths['/memories'] || definitions.memories),
    hasSummariesTable: Boolean(paths['/conversation_summaries'] || definitions.conversation_summaries),
    memoriesColumns: definitions.memories?.properties ? Object.keys(definitions.memories.properties) : [],
    summariesColumns: definitions.conversation_summaries?.properties ? Object.keys(definitions.conversation_summaries.properties) : [],
    matchRpc: rpcMeta('match_irfan_memories'),
    upsertRpc: rpcMeta('jarvis_upsert_memory'),
    schemaStatusRpc: rpcMeta('jarvis_memory_schema_status')
  };
}

function pickSelectColumns(availableColumns, desiredColumns, fallbackSelect) {
  if (!Array.isArray(availableColumns) || availableColumns.length === 0) return fallbackSelect;
  const chosen = desiredColumns.filter(col => availableColumns.includes(col));
  return chosen.length ? chosen.join(',') : fallbackSelect;
}

export async function runMemoryMigrationPreflight({
  supabaseUrl,
  serviceRoleKey,
  configuredOwnerId = '',
  fetchImpl = globalThis.fetch,
  pageSize = 500,
  maxPages = 1000
} = {}) {
  const normalizedConfiguredOwner = isPlaceholderOwner(configuredOwnerId) ? '' : String(configuredOwnerId).trim();

  const report = {
    readOnly: true,
    connected: false,
    status: 'BLOCKED', // 'SAFE TO APPLY' | 'BLOCKED' | 'INCONCLUSIVE'
    inspectionComplete: false,
    inspectionMethod: 'none',
    paginationProof: {
      memories: {complete: false, pagesFetched: 0, inspectedRows: 0, expectedTotal: null, reason: null},
      summaries: {complete: false, pagesFetched: 0, inspectedRows: 0, expectedTotal: null, reason: null}
    },
    memoriesTableExists: false,
    summariesTableExists: false,
    memoriesCount: 0,
    summariesCount: 0,
    configuredOwnerId: normalizedConfiguredOwner || null,
    requiredCanonicalOwnerId: null,
    distinctLegacyUserIds: [],
    distinctExistingOwnerIds: [],
    nullOwnershipCount: 0,
    initialTrimDuplicateGroups: [],
    initialTrimDuplicateCount: 0,
    normalizedDuplicateGroups: [],
    normalizedDuplicateCount: 0,
    hasOwnerIdColumn: false,
    hasFactNormColumn: false,
    rlsEnabled: {memories: null, summaries: null},
    existingPolicies: [],
    existingIndexes: [],
    existingRpcs: [],
    schemaStatusRpcAvailable: false,
    hardenedSchemaReady: false,
    safeToApplyMigration: false,
    blockingReasons: [],
    inconclusiveReasons: [],
    warnings: []
  };

  if (!supabaseUrl || !serviceRoleKey) {
    report.blockingReasons.push('SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing.');
    return report;
  }

  const base = String(supabaseUrl).replace(/\/+$/, '');

  // 1. Read-only PostgREST OpenAPI root inspection (tables, columns, RPC signatures)
  let openApi = null;
  try {
    const res = await fetchImpl(`${base}/rest/v1/`, {
      method: 'GET',
      headers: buildHeaders(serviceRoleKey, {Accept: 'application/openapi+json'}),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      report.blockingReasons.push(`Supabase REST root returned HTTP ${res.status}.`);
      return report;
    }
    report.connected = true;
    openApi = await res.json().catch(() => null);
  } catch (err) {
    report.blockingReasons.push(`Supabase connectivity failed: ${err?.message || err}`);
    return report;
  }

  const parsed = openApi ? parseOpenApiSchema(openApi) : null;
  if (parsed) {
    report.memoriesTableExists = parsed.hasMemoriesTable;
    report.summariesTableExists = parsed.hasSummariesTable;
    report.hasOwnerIdColumn = parsed.memoriesColumns.includes('owner_id') && parsed.summariesColumns.includes('owner_id');
    report.hasFactNormColumn = parsed.memoriesColumns.includes('fact_norm');
    if (parsed.matchRpc?.exists) report.existingRpcs.push({name: 'match_irfan_memories', params: parsed.matchRpc.params});
    if (parsed.upsertRpc?.exists) report.existingRpcs.push({name: 'jarvis_upsert_memory', params: parsed.upsertRpc.params});
    if (parsed.schemaStatusRpc?.exists) {
      report.schemaStatusRpcAvailable = true;
      report.existingRpcs.push({name: 'jarvis_memory_schema_status', params: parsed.schemaStatusRpc.params});
    }
  }

  // 2. Query read-only jarvis_memory_schema_status() RPC if installed
  let catalogStatus = null;
  try {
    const rpcRes = await fetchImpl(`${base}/rest/v1/rpc/jarvis_memory_schema_status`, {
      method: 'POST',
      headers: buildHeaders(serviceRoleKey, {'Content-Type': 'application/json'}),
      body: '{}',
      signal: AbortSignal.timeout(8000)
    });
    if (rpcRes.ok) {
      catalogStatus = await rpcRes.json().catch(() => null);
    }
  } catch {}

  const catalogProvidesCompleteProof = Boolean(
    catalogStatus &&
    typeof catalogStatus === 'object' &&
    catalogStatus.complete_inspection === true &&
    Array.isArray(catalogStatus.distinct_legacy_user_ids) &&
    Array.isArray(catalogStatus.distinct_existing_owner_ids) &&
    catalogStatus.duplicate_trim_facts !== undefined
  );

  if (catalogStatus && typeof catalogStatus === 'object') {
    report.schemaStatusRpcAvailable = true;
    report.memoriesTableExists = Boolean(catalogStatus.memories_table);
    report.summariesTableExists = Boolean(catalogStatus.summaries_table);
    report.rlsEnabled = {
      memories: Boolean(catalogStatus.memories_rls),
      summaries: Boolean(catalogStatus.summaries_rls)
    };
    report.existingPolicies = Array.isArray(catalogStatus.policies) ? catalogStatus.policies : [];
    report.existingIndexes = Array.isArray(catalogStatus.indexes) ? catalogStatus.indexes : [];
    if (Array.isArray(catalogStatus.rpcs) && catalogStatus.rpcs.length) {
      report.existingRpcs = catalogStatus.rpcs;
    }
  }

  if (catalogProvidesCompleteProof) {
    report.inspectionMethod = 'schema_status_rpc';
    report.inspectionComplete = true;
    report.memoriesCount = Number(catalogStatus.memories_count || 0);
    report.summariesCount = Number(catalogStatus.summaries_count || 0);
    report.nullOwnershipCount = Number(catalogStatus.null_owner_count || 0);
    report.normalizedDuplicateCount = Number(catalogStatus.duplicate_normalized_facts || 0);
    report.initialTrimDuplicateCount = Number(catalogStatus.duplicate_trim_facts || 0);
    report.distinctLegacyUserIds = [...new Set(catalogStatus.distinct_legacy_user_ids.map(String).filter(Boolean))].sort();
    report.distinctExistingOwnerIds = [...new Set(catalogStatus.distinct_existing_owner_ids.map(String).filter(Boolean))].sort();
    report.paginationProof = {
      memories: {complete: true, pagesFetched: 1, inspectedRows: report.memoriesCount, expectedTotal: report.memoriesCount, reason: null},
      summaries: {complete: true, pagesFetched: 1, inspectedRows: report.summariesCount, expectedTotal: report.summariesCount, reason: null}
    };
  } else {
    // 3. Full paginated read-only inspection of BOTH public.memories AND public.conversation_summaries
    report.inspectionMethod = 'paginated_rest';
    const memSelect = pickSelectColumns(
      parsed?.memoriesColumns,
      ['id', 'user_id', 'owner_id', 'fact', 'fact_norm'],
      'id,user_id,fact'
    );
    const sumSelect = pickSelectColumns(
      parsed?.summariesColumns,
      ['id', 'user_id', 'owner_id'],
      'id,user_id'
    );

    const memPage = await fetchAllTableRowsPaginated({
      base,
      table: 'memories',
      select: memSelect,
      serviceRoleKey,
      fetchImpl,
      pageSize,
      maxPages
    });

    report.memoriesTableExists = memPage.exists;
    report.memoriesCount = memPage.rows.length;
    report.paginationProof.memories = {
      complete: memPage.complete,
      pagesFetched: memPage.pagesFetched,
      inspectedRows: memPage.rows.length,
      expectedTotal: memPage.expectedTotal,
      reason: memPage.reason
    };

    const sumPage = await fetchAllTableRowsPaginated({
      base,
      table: 'conversation_summaries',
      select: sumSelect,
      serviceRoleKey,
      fetchImpl,
      pageSize,
      maxPages
    });

    report.summariesTableExists = sumPage.exists;
    report.summariesCount = sumPage.rows.length;
    report.paginationProof.summaries = {
      complete: sumPage.complete,
      pagesFetched: sumPage.pagesFetched,
      inspectedRows: sumPage.rows.length,
      expectedTotal: sumPage.expectedTotal,
      reason: sumPage.reason
    };

    if (!memPage.complete) {
      report.inconclusiveReasons.push(memPage.reason || 'Incomplete pagination for public.memories.');
    }
    if (!sumPage.complete) {
      report.inconclusiveReasons.push(sumPage.reason || 'Incomplete pagination for public.conversation_summaries.');
    }
    report.inspectionComplete = memPage.complete && sumPage.complete;

    const legacySet = new Set();
    const existingOwnerSet = new Set();

    // Collect ownership values from BOTH tables
    for (const row of memPage.rows) {
      if (row && Object.prototype.hasOwnProperty.call(row, 'owner_id')) report.hasOwnerIdColumn = true;
      if (row && Object.prototype.hasOwnProperty.call(row, 'fact_norm')) report.hasFactNormColumn = true;
      const uid = row?.user_id !== undefined && row?.user_id !== null ? String(row.user_id).trim() : '';
      const oid = row?.owner_id !== undefined && row?.owner_id !== null ? String(row.owner_id).trim() : '';
      if (uid) legacySet.add(uid);
      if (oid) existingOwnerSet.add(oid);
      if (!oid && !uid) report.nullOwnershipCount++;
    }

    for (const row of sumPage.rows) {
      const uid = row?.user_id !== undefined && row?.user_id !== null ? String(row.user_id).trim() : '';
      const oid = row?.owner_id !== undefined && row?.owner_id !== null ? String(row.owner_id).trim() : '';
      if (uid) legacySet.add(uid);
      if (oid) existingOwnerSet.add(oid);
      if (!oid && !uid) report.nullOwnershipCount++;
    }

    report.distinctLegacyUserIds = Array.from(legacySet).sort();
    report.distinctExistingOwnerIds = Array.from(existingOwnerSet).sort();

    // Determine effective post-migration owner bucket for NULL-owner rows so duplicates between
    // legacy owned rows and NULL rows (which merge into the same canonical owner) are caught!
    const inferredTargetOwner =
      report.distinctExistingOwnerIds.length === 1
        ? report.distinctExistingOwnerIds[0]
        : report.distinctLegacyUserIds.length === 1
        ? report.distinctLegacyUserIds[0]
        : normalizedConfiguredOwner || '__canonical__';

    const trimGroups = new Map();
    const normGroups = new Map();

    for (const row of memPage.rows) {
      const uid = row?.user_id !== undefined && row?.user_id !== null ? String(row.user_id).trim() : '';
      const oid = row?.owner_id !== undefined && row?.owner_id !== null ? String(row.owner_id).trim() : '';
      const effectiveOwner = oid || uid || inferredTargetOwner;

      // 1) Initial migration duplicate check: exact lower(trim(fact)) matching 20261114000000 unique index
      const tf = normalizeTrimFact(row?.fact);
      const trimList = trimGroups.get(tf) || [];
      trimList.push({id: row?.id, owner: effectiveOwner});
      trimGroups.set(tf, trimList);

      // 2) Hardening migration duplicate check: per-owner lower(regexp_replace(trim(fact), '\s+', ' ', 'g'))
      const fn = normalizeMemoryFact(row?.fact);
      const normKey = `${effectiveOwner}::${fn}`;
      const normList = normGroups.get(normKey) || [];
      normList.push({id: row?.id, owner: effectiveOwner});
      normGroups.set(normKey, normList);
    }

    for (const [, items] of trimGroups.entries()) {
      if (items.length > 1) {
        report.initialTrimDuplicateGroups.push({
          count: items.length,
          ids: items.map(i => i.id)
        });
        report.initialTrimDuplicateCount += items.length - 1;
      }
    }

    for (const [, items] of normGroups.entries()) {
      if (items.length > 1) {
        report.normalizedDuplicateGroups.push({
          owner: items[0].owner,
          count: items.length,
          ids: items.map(i => i.id)
        });
        report.normalizedDuplicateCount += items.length - 1;
      }
    }
  }

  // 4. Canonical Owner Consistency & Preflight Safety Evaluation
  if (!report.memoriesTableExists) {
    report.blockingReasons.push('Missing public.memories table (apply 20261114000000_irfan_memories_and_summaries.sql first).');
  }
  if (!report.summariesTableExists) {
    report.blockingReasons.push('Missing public.conversation_summaries table (apply 20261114000000_irfan_memories_and_summaries.sql first).');
  }

  if (report.distinctLegacyUserIds.length > 1) {
    report.blockingReasons.push(
      `Multiple distinct legacy user_id owners detected across memories and conversation_summaries (${report.distinctLegacyUserIds.length}: ${report.distinctLegacyUserIds.join(', ')}); explicit owner mapping required before migrating.`
    );
  }
  if (report.distinctExistingOwnerIds.length > 1) {
    report.blockingReasons.push(
      `Multiple distinct existing owner_id values detected across memories and conversation_summaries (${report.distinctExistingOwnerIds.length}: ${report.distinctExistingOwnerIds.join(', ')}); refusing to merge or overwrite ownership.`
    );
  }
  if (
    report.distinctExistingOwnerIds.length === 1 &&
    report.distinctLegacyUserIds.length === 1 &&
    report.distinctExistingOwnerIds[0] !== report.distinctLegacyUserIds[0]
  ) {
    report.blockingReasons.push(
      `Existing owner_id (${report.distinctExistingOwnerIds[0]}) conflicts with legacy user_id (${report.distinctLegacyUserIds[0]}); reconcile ownership before migrating.`
    );
  }

  // Compute the ONE required canonical owner ID that migration AND runtime JARVIS_OWNER_ID must share
  if (report.distinctExistingOwnerIds.length === 1) {
    report.requiredCanonicalOwnerId = report.distinctExistingOwnerIds[0];
  } else if (report.distinctLegacyUserIds.length === 1) {
    report.requiredCanonicalOwnerId = report.distinctLegacyUserIds[0];
  } else if (normalizedConfiguredOwner) {
    report.requiredCanonicalOwnerId = normalizedConfiguredOwner;
  } else {
    report.requiredCanonicalOwnerId = null;
  }

  if (!normalizedConfiguredOwner) {
    if (report.requiredCanonicalOwnerId) {
      report.blockingReasons.push(
        `JARVIS_OWNER_ID is not configured. Required canonical JARVIS_OWNER_ID for this database is "${report.requiredCanonicalOwnerId}". Set JARVIS_OWNER_ID=${report.requiredCanonicalOwnerId} and SET LOCAL jarvis.canonical_owner_id = '${report.requiredCanonicalOwnerId}' before applying.`
      );
    } else {
      report.blockingReasons.push(
        'JARVIS_OWNER_ID is not configured. Set an explicit canonical JARVIS_OWNER_ID (and matching SET LOCAL jarvis.canonical_owner_id) before applying; silent default "owner" is disabled.'
      );
    }
  } else if (report.requiredCanonicalOwnerId && normalizedConfiguredOwner !== report.requiredCanonicalOwnerId) {
    report.blockingReasons.push(
      `OWNER_MISMATCH: Configured JARVIS_OWNER_ID ("${normalizedConfiguredOwner}") does not match existing database owner ("${report.requiredCanonicalOwnerId}"). Set both JARVIS_OWNER_ID and jarvis.canonical_owner_id to "${report.requiredCanonicalOwnerId}".`
    );
  }

  if (report.initialTrimDuplicateCount > 0 && !report.existingIndexes.includes('memories_owner_fact_norm_uidx')) {
    report.blockingReasons.push(
      `Found ${report.initialTrimDuplicateCount} lower(trim(fact)) duplicate fact collision(s) matching initial migration unique index; reconcile duplicates before applying.`
    );
  }
  if (report.normalizedDuplicateCount > 0) {
    report.blockingReasons.push(
      `Found ${report.normalizedDuplicateCount} normalized duplicate fact collision(s); reconcile duplicates before creating memories_owner_fact_norm_uidx.`
    );
  }

  // Determine strict 3-way verdict: SAFE TO APPLY | BLOCKED | INCONCLUSIVE
  if (report.blockingReasons.length > 0) {
    report.status = 'BLOCKED';
    report.safeToApplyMigration = false;
  } else if (!report.inspectionComplete || report.inconclusiveReasons.length > 0) {
    report.status = 'INCONCLUSIVE';
    report.safeToApplyMigration = false;
  } else {
    report.status = 'SAFE TO APPLY';
    report.safeToApplyMigration = true;
  }

  // 5. Evaluate hardened runtime DB readiness (for doctor.mjs check)
  const readinessFailures = [];
  if (!report.memoriesTableExists) readinessFailures.push('public.memories table is missing');
  if (!report.summariesTableExists) readinessFailures.push('public.conversation_summaries table is missing');
  if (!report.hasOwnerIdColumn && !catalogStatus) readinessFailures.push('owner_id column missing on memory tables');
  if (!report.hasFactNormColumn && !catalogStatus) readinessFailures.push('fact_norm column missing on public.memories');

  if (!normalizedConfiguredOwner) {
    readinessFailures.push('JARVIS_OWNER_ID is missing (explicit canonical owner ID is required)');
  } else if (report.distinctExistingOwnerIds.length > 1) {
    readinessFailures.push(`Multiple distinct owner_id values exist in database (${report.distinctExistingOwnerIds.join(', ')})`);
  } else if (report.distinctExistingOwnerIds.length === 1 && report.distinctExistingOwnerIds[0] !== normalizedConfiguredOwner) {
    readinessFailures.push(
      `OWNER_MISMATCH: Configured JARVIS_OWNER_ID ("${normalizedConfiguredOwner}") does not match migrated database owner ("${report.distinctExistingOwnerIds[0]}")`
    );
  } else if (
    report.distinctExistingOwnerIds.length === 0 &&
    report.distinctLegacyUserIds.length === 1 &&
    report.distinctLegacyUserIds[0] !== normalizedConfiguredOwner
  ) {
    readinessFailures.push(
      `OWNER_MISMATCH: Configured JARVIS_OWNER_ID ("${normalizedConfiguredOwner}") does not match legacy database user_id ("${report.distinctLegacyUserIds[0]}")`
    );
  }

  if (!report.inspectionComplete) {
    readinessFailures.push('INCONCLUSIVE: Complete inspection of memory tables could not be proven');
  }

  const matchRpcEntry = report.existingRpcs.find(r => r.name === 'match_irfan_memories');
  const upsertRpcEntry = report.existingRpcs.find(r => r.name === 'jarvis_upsert_memory');
  if (!matchRpcEntry) {
    readinessFailures.push('match_irfan_memories RPC is missing');
  } else {
    const argsStr = Array.isArray(matchRpcEntry.params) ? matchRpcEntry.params.join(',') : String(matchRpcEntry.args || '');
    if (!argsStr.includes('p_owner_id')) {
      readinessFailures.push('match_irfan_memories RPC has outdated signature (missing required p_owner_id parameter)');
    }
  }
  if (!upsertRpcEntry) {
    readinessFailures.push('jarvis_upsert_memory atomic RPC is missing (apply 20261118000000_memory_privacy_ownership_hardening.sql)');
  } else {
    const argsStr = Array.isArray(upsertRpcEntry.params) ? upsertRpcEntry.params.join(',') : String(upsertRpcEntry.args || '');
    if (!argsStr.includes('p_owner_id') || !argsStr.includes('p_fact')) {
      readinessFailures.push('jarvis_upsert_memory RPC has unexpected parameter signature');
    }
  }

  if (catalogStatus) {
    if (!report.rlsEnabled.memories || !report.rlsEnabled.summaries) {
      readinessFailures.push('RLS is not enabled on both memories and conversation_summaries');
    }
    const unsafePolicy = report.existingPolicies.find(p => /authenticated_select/i.test(String(p?.name || '')));
    if (unsafePolicy) {
      readinessFailures.push(`Insecure policy still active: ${unsafePolicy.name}`);
    }
    const hasServicePolicyMem = report.existingPolicies.some(p => p.table === 'memories' && p.name === 'service_role_all_memories');
    const hasServicePolicySum = report.existingPolicies.some(p => p.table === 'conversation_summaries' && p.name === 'service_role_all_summaries');
    if (!hasServicePolicyMem || !hasServicePolicySum) {
      readinessFailures.push('Missing required service_role_all_* RLS policies');
    }
    if (!report.existingIndexes.includes('memories_owner_fact_norm_uidx')) {
      readinessFailures.push('Missing unique index memories_owner_fact_norm_uidx');
    }
    if (report.nullOwnershipCount > 0) {
      readinessFailures.push(`Found ${report.nullOwnershipCount} memory/summary row(s) with null/blank owner_id`);
    }
  }

  report.readinessFailures = readinessFailures;
  report.hardenedSchemaReady = report.connected && readinessFailures.length === 0;

  return report;
}
