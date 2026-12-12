// Unit & integration tests for JARVIS P4 Pre-Approval Scheduling, Content Freezing,
// Missed-Run Policy Evaluator, WhatsApp Quota & Ban Risk Disclosure.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

// Mock electron in require.cache
try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getPath: name => path.join(os.tmpdir(), 'jarvis-test', name)
      }
    }
  };
} catch {}

const {
  hashWhatsAppContent,
  hashGmailContent,
  evaluateMissedRunPolicy,
  WHATSAPP_BAN_RISK_NOTICE
} = require('../dist/whatsapp-core.js');

test.describe('P4 Pre-Approval & SHA-256 Content Freezing', () => {
  test('hashWhatsAppContent generates deterministic SHA-256 hex string', () => {
    const hash1 = hashWhatsAppContent('+92 300 1234567', 'Meeting confirmed for 10 AM');
    const hash2 = hashWhatsAppContent('923001234567', 'Meeting confirmed for 10 AM');
    const hash3 = hashWhatsAppContent('+92-300-1234567', '  Meeting confirmed for 10 AM  ');

    // Phone number formatting variations and whitespace normalize to identical hash
    assert.equal(hash1, hash2);
    assert.equal(hash1, hash3);
    assert.equal(typeof hash1, 'string');
    assert.equal(hash1.length, 64); // SHA-256 hex is 64 characters
  });

  test('editing WhatsApp content or recipient invalidates frozen hash', () => {
    const originalHash = hashWhatsAppContent('923001234567', 'Original approved message text');

    // Modifying message text
    const editedBodyHash = hashWhatsAppContent('923001234567', 'Modified text after approval');
    assert.notEqual(originalHash, editedBodyHash, 'Editing message text must invalidate the frozen hash');

    // Modifying recipient
    const editedRecipientHash = hashWhatsAppContent('923009999999', 'Original approved message text');
    assert.notEqual(originalHash, editedRecipientHash, 'Changing recipient must invalidate the frozen hash');
  });

  test('hashGmailContent generates deterministic SHA-256 and invalidates on edit', () => {
    const hash1 = hashGmailContent('client@example.com', 'Quarterly Report', 'Attached is the quarterly report.');
    const hash2 = hashGmailContent('  CLIENT@example.com  ', 'Quarterly Report', 'Attached is the quarterly report.');

    // Case-insensitive email and whitespace normalization
    assert.equal(hash1, hash2);
    assert.equal(hash1.length, 64);

    // Modifying subject invalidates hash
    const editedSubjectHash = hashGmailContent('client@example.com', 'Different Subject', 'Attached is the quarterly report.');
    assert.notEqual(hash1, editedSubjectHash);

    // Modifying body invalidates hash
    const editedBodyHash = hashGmailContent('client@example.com', 'Quarterly Report', 'Tampered body content.');
    assert.notEqual(hash1, editedBodyHash);
  });
});

test.describe('P4 Missed-Run Policy Evaluator (PC Asleep / Offline Recovery)', () => {
  test('on-time execution (delay <= 5m) proceeds normally', () => {
    const scheduledTime = new Date('2026-11-05T08:00:00Z').toISOString();
    const runTime = new Date('2026-11-05T08:02:30Z').getTime(); // 2.5 min delay

    const decision = evaluateMissedRunPolicy(scheduledTime, runTime, 'send_late', 60);
    assert.equal(decision.action, 'execute_normal');
    assert.equal(decision.delayMinutes, 2);
  });

  test('default policy send_late executes with notice when within grace window (e.g. 15m delay)', () => {
    const scheduledTime = new Date('2026-11-05T08:00:00Z').toISOString();
    const runTime = new Date('2026-11-05T08:15:00Z').getTime(); // 15 min delay after wake

    const decision = evaluateMissedRunPolicy(scheduledTime, runTime, 'send_late', 60);
    assert.equal(decision.action, 'execute_late');
    assert.equal(decision.delayMinutes, 15);
    assert.ok(decision.notice.includes('+15m delay'));
    assert.ok(decision.notice.includes('within 60m grace window'));
  });

  test('default policy falls back to ask_user when delay exceeds grace window (e.g. 120m delay)', () => {
    const scheduledTime = new Date('2026-11-05T08:00:00Z').toISOString();
    const runTime = new Date('2026-11-05T10:00:00Z').getTime(); // 2 hour delay (exceeds 60m grace)

    const decision = evaluateMissedRunPolicy(scheduledTime, runTime, 'send_late', 60);
    assert.equal(decision.action, 'ask_user');
    assert.equal(decision.delayMinutes, 120);
    assert.ok(decision.reason.includes('exceeds 60m grace window'));
    assert.ok(decision.reason.includes('user confirmation required'));
  });

  test('policy "skip" skips execution regardless of delay', () => {
    const scheduledTime = new Date('2026-11-05T08:00:00Z').toISOString();
    const runTime = new Date('2026-11-05T08:20:00Z').getTime(); // 20 min delay

    const decision = evaluateMissedRunPolicy(scheduledTime, runTime, 'skip', 60);
    assert.equal(decision.action, 'skip');
    assert.equal(decision.delayMinutes, 20);
    assert.ok(decision.reason.includes('Skipped: PC was offline'));
  });

  test('policy "ask" always prompts user when delay > 5 minutes', () => {
    const scheduledTime = new Date('2026-11-05T08:00:00Z').toISOString();
    const runTime = new Date('2026-11-05T08:10:00Z').getTime(); // 10 min delay

    const decision = evaluateMissedRunPolicy(scheduledTime, runTime, 'ask', 60);
    assert.equal(decision.action, 'ask_user');
    assert.equal(decision.delayMinutes, 10);
  });
});

test.describe('P4 WhatsApp Ban Risk Disclosure & Safety Guardrails', () => {
  test('WHATSAPP_BAN_RISK_NOTICE explains unofficial emulator, TOS violation, ban risks, and mitigation in plain words', () => {
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('whatsapp-web.js'));
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('Terms of Service'));
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('permanent phone number bans'));
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('30 message/day cap'));
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('3-second spacing'));
    assert.ok(WHATSAPP_BAN_RISK_NOTICE.includes('dedicated secondary number'));
  });
});
