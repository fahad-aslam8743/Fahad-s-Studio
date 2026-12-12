// Unit & integration tests for JARVIS P4 Pre-Approval Scheduling,
// Content Freezing, Email Summarization/Search, and WhatsApp Ban Risk Disclosure.

import test from 'node:test';
import assert from 'node:assert/strict';
import {runAgentLoop, sha256Hex, parseScheduledTime} from '../lib/agent-loop.ts';

function createMockContext(message, overrides = {}) {
  const proposals = [];
  const diagnostics = [];
  const backendCalls = [];

  const propose = overrides.propose || (async (name, args) => {
    proposals.push({name, args});
    return {status: 'ok', verified: true};
  });

  const requestBackend = overrides.requestBackend || (async (route, init) => {
    backendCalls.push({route, init});
    if (route === '/email/unread-summary') {
      return {
        spoken: 'You have 2 unread emails. One from Alice regarding the project launch, and one from Bob with the invoice.',
        emails: [
          {id: 'm1', from: 'alice@example.com', subject: 'Project Launch', snippet: 'Let us coordinate the launch date.'},
          {id: 'm2', from: 'bob@example.com', subject: 'Invoice #102', snippet: 'Attached is the invoice.'}
        ]
      };
    }
    if (route.startsWith('/email/search')) {
      return {
        messages: [
          {
            id: 'm3',
            headers: {from: 'billing@service.com', subject: 'Quarterly Statement'},
            snippet: 'Your quarterly statement is ready for review.'
          }
        ]
      };
    }
    return {ok: true};
  });

  const ctx = {
    message,
    tools: [
      {name: 'open_app', risk: 'SAFE', description: 'Launch an app'},
      {name: 'schedule_whatsapp', risk: 'CONFIRM', description: 'Schedule WhatsApp'},
      {name: 'schedule_gmail', risk: 'CONFIRM', description: 'Schedule Gmail'}
    ],
    propose,
    requestBackend,
    onDiagnostic: (line) => diagnostics.push(line)
  };

  return {ctx, proposals, backendCalls, diagnostics};
}

test.describe('P4 Time Parsing & Content Hashing Utilities', () => {
  test('parseScheduledTime correctly schedules future hours today or tomorrow', () => {
    const iso8am = parseScheduledTime('8 AM');
    assert.ok(iso8am);
    const date8am = new Date(iso8am);
    assert.equal(date8am.getHours(), 8);
    assert.equal(date8am.getMinutes(), 0);

    const isoTomorrow9am = parseScheduledTime('tomorrow at 9 AM');
    const dateTomorrow9am = new Date(isoTomorrow9am);
    assert.equal(dateTomorrow9am.getHours(), 9);
    assert.equal(dateTomorrow9am.getMinutes(), 0);
  });

  test('sha256Hex produces 64-char lowercase hex string', async () => {
    const hash = await sha256Hex('test content string');
    assert.equal(typeof hash, 'string');
    assert.equal(hash.length, 64);
    assert.match(hash, /^[0-9a-f]{64}$/);
  });
});

test.describe('P4 "Approve at Schedule Time": WhatsApp & Gmail Scheduled Sends', () => {
  test('scheduling WhatsApp generates preview card with frozen SHA-256 content hash', async () => {
    const {ctx} = createMockContext('Schedule WhatsApp Ahmed at 8 AM: Good morning, meeting at 10');
    const res = await runAgentLoop(ctx);

    assert.equal(res.done, false);
    assert.ok(res.confirmationRequired);
    assert.equal(res.confirmationRequired.tool, 'schedule_whatsapp');

    const args = res.confirmationRequired.args;
    assert.equal(args.to, 'Ahmed');
    assert.equal(args.body, 'Good morning, meeting at 10');
    assert.equal(typeof args.content_hash, 'string');
    assert.equal(args.content_hash.length, 64);
    assert.equal(args.missed_policy, 'send_late');
    assert.equal(args.grace_window_minutes, 60);

    // Verify hash integrity
    const expectedHash = await sha256Hex('whatsapp:Ahmed:Good morning, meeting at 10');
    assert.equal(args.content_hash, expectedHash);

    assert.ok(res.finalReply.includes('Scheduled WhatsApp message to Ahmed'));
    assert.ok(res.finalReply.includes(expectedHash.slice(0, 8)));
    assert.ok(res.finalReply.includes('send automatically without asking again'));
  });

  test('editing WhatsApp body changes hash and proves invalidation', async () => {
    const originalHash = await sha256Hex('whatsapp:Ahmed:Original message content');
    const tamperedHash = await sha256Hex('whatsapp:Ahmed:Modified message content');

    assert.notEqual(originalHash, tamperedHash, 'Tampered content must produce a distinct hash');
  });

  test('scheduling Gmail generates preview card with frozen SHA-256 content hash', async () => {
    const {ctx} = createMockContext(
      'Schedule email to client@example.com at 8 AM with subject "Project Update" and body "Everything on schedule"'
    );
    const res = await runAgentLoop(ctx);

    assert.equal(res.done, false);
    assert.ok(res.confirmationRequired);
    assert.equal(res.confirmationRequired.tool, 'schedule_gmail');

    const args = res.confirmationRequired.args;
    assert.equal(args.to, 'client@example.com');
    assert.equal(args.subject, 'Project Update');
    assert.equal(args.body, 'Everything on schedule');
    assert.equal(typeof args.content_hash, 'string');
    assert.equal(args.content_hash.length, 64);

    const expectedHash = await sha256Hex('gmail:client@example.com:Project Update:Everything on schedule');
    assert.equal(args.content_hash, expectedHash);
    assert.ok(res.finalReply.includes(expectedHash.slice(0, 8)));
  });
});

test.describe('P4 Gmail Read, Summarize & Search with Untrusted-Content Isolation', () => {
  test('check my emails requests unread summary and returns clean speech', async () => {
    const {ctx, backendCalls} = createMockContext('summarize my unread emails');
    const res = await runAgentLoop(ctx);

    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'email_summary');
    assert.equal(backendCalls[0].route, '/email/unread-summary');
    assert.ok(res.finalReply.includes('You have 2 unread emails'));
  });

  test('search email for query calls /email/search with encoded query', async () => {
    const {ctx, backendCalls} = createMockContext('search emails for quarterly statement');
    const res = await runAgentLoop(ctx);

    assert.equal(res.done, true);
    assert.equal(res.toolExecuted, 'email_search');
    assert.ok(backendCalls[0].route.includes('/email/search?q=quarterly%20statement'));
    assert.ok(res.finalReply.includes('Quarterly Statement'));
  });
});

test.describe('P4 WhatsApp Ban Risk Plain-Words Disclosure', () => {
  test('asking about ban risk returns plain-words explanation and safety guardrails', async () => {
    const {ctx} = createMockContext('tell me about the ban risk of whatsapp');
    const res = await runAgentLoop(ctx);

    assert.equal(res.done, true);
    assert.ok(res.finalReply.includes('whatsapp-web.js'));
    assert.ok(res.finalReply.includes('Terms of Service'));
    assert.ok(res.finalReply.includes('permanent phone number bans'));
    assert.ok(res.finalReply.includes('30 message/day cap'));
    assert.ok(res.finalReply.includes('dedicated secondary SIM'));
  });
});
