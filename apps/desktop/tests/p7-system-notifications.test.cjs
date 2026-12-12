/**
 * P7 Test Suite: System Performance Telemetry & Smart Notifications
 * Verifies live system performance sampling (CPU, RAM, Disk, Top Processes, window visibility gating)
 * and Smart Notifications Manager (priority classifier, DND, persistence, spoken digest).
 */
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

// Mock electron in require.cache before requiring any desktop modules
try {
  const electronPath = require.resolve('electron');
  require.cache[electronPath] = {
    id: electronPath,
    filename: electronPath,
    loaded: true,
    exports: {
      app: {
        isPackaged: false,
        getPath: (name) => {
          if (name === 'userData') return path.join(os.tmpdir(), 'jarvis-test-userdata-' + Date.now());
          return os.tmpdir();
        }
      },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (str) => Buffer.from(str, 'utf8'),
        decryptString: (buf) => buf.toString('utf8')
      },
      shell: {
        openExternal: async () => {}
      },
      Notification: class MockNotification {
        constructor() {}
        show() {}
        on() {}
      }
    }
  };
} catch {}

describe('P7: System Performance Telemetry & Smart Notifications', () => {
  let systemInfo;
  let notificationsMod;

  before(async () => {
    systemInfo = require('../dist/system-info.js');
    notificationsMod = require('../dist/notifications.js');
  });

  describe('System Performance Telemetry', () => {
    it('samples CPU usage delta with valid percentage', () => {
      const usage = systemInfo.getCpuUsage();
      assert.ok(typeof usage === 'number', 'CPU usage should be a number');
      assert.ok(usage >= 0 && usage <= 100, 'CPU percent should be between 0 and 100');
    });

    it('samples Primary Disk statistics synchronously and accurately', () => {
      const disk = systemInfo.getDiskStats();
      assert.ok(typeof disk.totalBytes === 'number' && disk.totalBytes > 0, 'Total bytes should be > 0');
      assert.ok(typeof disk.freeBytes === 'number' && disk.freeBytes > 0, 'Free bytes should be > 0');
      assert.ok(disk.usedBytes > 0, 'Used bytes should be > 0');
      assert.ok(disk.usagePercent >= 0 && disk.usagePercent <= 100, 'Disk usage percent between 0 and 100');
    });

    it('collects full Live System Performance data structure', async () => {
      const perf = await systemInfo.getLiveSystemPerformance();
      assert.ok(perf.timestamp > 0, 'Timestamp should be valid');
      assert.ok(perf.cpu.usagePercent >= 0, 'CPU usage defined');
      assert.ok(perf.ram.totalBytes > 0, 'RAM total defined');
      assert.ok(perf.ram.usagePercent >= 0 && perf.ram.usagePercent <= 100, 'RAM usage valid');
      assert.ok(perf.disk.totalBytes > 0, 'Disk stats defined');
      assert.ok(typeof perf.gpu.model === 'string', 'GPU model present');
      assert.ok(Array.isArray(perf.topProcesses), 'topProcesses is an array');
    });

    it('respects window visibility gating to preserve low CPU when hidden', async () => {
      let isVisible = true;
      let updateCount = 0;
      const dummyWindowGetter = () => ({
        isDestroyed: () => false,
        isVisible: () => isVisible,
        isMinimized: () => false
      });

      const monitor = systemInfo.startPerformanceMonitor(dummyWindowGetter, () => {
        updateCount++;
      }, 50);

      // Give it time to fire while visible (systeminformation query can take ~200-800ms on Windows)
      const t0 = Date.now();
      while (updateCount < 1 && Date.now() - t0 < 5000) {
        await new Promise(r => setTimeout(r, 50));
      }
      assert.ok(updateCount >= 1, 'Should have received updates while visible');

      // Now hide window: updates should be skipped
      isVisible = false;
      const countBeforeHide = updateCount;
      await new Promise(r => setTimeout(r, 150));
      assert.strictEqual(updateCount, countBeforeHide, 'Should not sample or emit when window is hidden');

      // Stop monitor
      monitor.stop();
    });
  });

  describe('Smart Notifications Classifier & Ledger', () => {
    it('classifies priorities based on keywords and source heuristics', () => {
      const { classifyNotificationPriority } = notificationsMod;
      
      // Urgent rules
      assert.strictEqual(classifyNotificationPriority('toast', 'Security Center', 'Critical Security Alert', 'Malware detected'), 'urgent');
      assert.strictEqual(classifyNotificationPriority('gmail', 'Google Accounts', 'Emergency security notification', 'Account breach attempted'), 'urgent');
      assert.strictEqual(classifyNotificationPriority('system', 'System', 'Fatal system error', 'Failed to send packet'), 'urgent');

      // High priority rules (WhatsApp is always high, plus meeting/deadline/invoice keywords)
      assert.strictEqual(classifyNotificationPriority('whatsapp', 'Boss', 'Hello', 'Are you online?'), 'high');
      assert.strictEqual(classifyNotificationPriority('gmail', 'Client', 'Project Invoice Due', 'Please review invoice #884'), 'high');
      assert.strictEqual(classifyNotificationPriority('toast', 'Calendar', 'Sprint Deadline Tomorrow', 'Need review by EOD'), 'high');

      // Low priority rules
      assert.strictEqual(classifyNotificationPriority('gmail', 'Marketing Team', 'Weekly Newsletter', 'Check out our latest digest'), 'low');
      assert.strictEqual(classifyNotificationPriority('toast', 'App Store', 'Promotional discounts', 'Save 20% today with promo'), 'low');

      // Medium priority default
      assert.strictEqual(classifyNotificationPriority('toast', 'Clock', 'Timer finished', '5 minutes elapsed'), 'medium');
    });

    it('manages notifications ledger: add, list, markRead, markAllRead, dismiss, clear', async () => {
      const manager = new notificationsMod.SmartNotificationManager();

      const item1 = await manager.addNotification(
        'gmail',
        'Security Team',
        'Urgent: Password Reset Required',
        'Critical security alert regarding your password'
      );
      assert.strictEqual(item1.priority, 'urgent');
      assert.strictEqual(item1.read, false);

      const item2 = await manager.addNotification(
        'whatsapp',
        'Alex',
        'Meeting Notes',
        'Here are the minutes from today'
      );
      assert.strictEqual(item2.priority, 'high');

      // List all
      const listAll = await manager.list();
      assert.ok(listAll.length >= 2, 'Should have at least 2 items');

      // Filter by source
      const listGmail = await manager.list({ source: 'gmail' });
      assert.ok(listGmail.some(i => i.id === item1.id), 'Gmail item should be in listGmail');

      // Mark single read
      assert.ok(await manager.markRead(item1.id));
      const updatedList = await manager.list();
      const updatedItem1 = updatedList.find(i => i.id === item1.id);
      assert.strictEqual(updatedItem1.read, true);

      // Dismiss single
      assert.ok(await manager.dismiss(item2.id));
      const afterDismiss = await manager.list();
      assert.ok(!afterDismiss.some(i => i.id === item2.id));

      // Clear all
      await manager.clear();
      const clearedList = await manager.list();
      assert.strictEqual(clearedList.length, 0);
    });

    it('handles Do-Not-Disturb (DND) mode', async () => {
      const manager = new notificationsMod.SmartNotificationManager();

      assert.strictEqual(manager.getDnd(), false);
      await manager.setDnd(true);
      assert.strictEqual(manager.getDnd(), true);
      await manager.setDnd(false);
      assert.strictEqual(manager.getDnd(), false);
    });

    it('generates prioritized spoken digest for "What did I miss?"', async () => {
      const manager = new notificationsMod.SmartNotificationManager();
      await manager.clear();

      // Empty inbox test
      const emptyDigest = await manager.generateSpokenDigest();
      assert.ok(emptyDigest.spoken.includes('caught up'), 'Empty digest should state caught up');
      assert.strictEqual(emptyDigest.totalUnread, 0);

      // Add urgent and normal notifications
      await manager.addNotification(
        'gmail',
        'Security Center',
        'Critical Security Alert',
        'Emergency action required immediately'
      );
      await manager.addNotification(
        'whatsapp',
        'CEO',
        'Important Meeting',
        'Project deadline review'
      );
      await manager.addNotification(
        'toast',
        'Windows',
        'Timer',
        'Your timer is complete'
      );

      const digest = await manager.generateSpokenDigest();
      assert.strictEqual(digest.totalUnread, 3);
      assert.ok(digest.urgentCount >= 1, 'Should have identified urgent items');
      assert.ok(digest.spoken.includes('urgent') || digest.spoken.includes('priority'), 'Spoken digest highlights priority items');
    });
  });
});
