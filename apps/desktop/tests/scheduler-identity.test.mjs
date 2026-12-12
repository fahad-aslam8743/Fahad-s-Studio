import test from 'node:test';
import assert from 'node:assert/strict';
import {getTaskRunId, getTaskAttemptId} from '../src/scheduler-identity.ts';

test('run ID prefers persisted pending_run_id over a retry backoff timestamp', () => {
  const task = {id: 'task-1', pending_run_id: 'task-1:original-occurrence', next_run_at: '2026-11-07T12:01:00.000Z', retry_count: 1};
  assert.equal(getTaskRunId(task), 'task-1:original-occurrence');
  assert.equal(getTaskAttemptId(task), 'task-1:original-occurrence:attempt:1');
});

test('attempt identity changes per retry while logical run identity stays stable', () => {
  const first = {id: 'task-2', next_run_at: '2026-11-07T12:00:00.000Z', retry_count: 0};
  const persisted = getTaskRunId(first);
  const afterFailure = {...first, pending_run_id: persisted, next_run_at: '2026-11-07T12:00:30.000Z', retry_count: 1};
  assert.equal(getTaskRunId(afterFailure), persisted);
  assert.notEqual(getTaskAttemptId(first), getTaskAttemptId(afterFailure));
});

test('new scheduled occurrence uses the new next_run_at after pending run is cleared', () => {
  const task = {id: 'task-3', next_run_at: '2026-11-08T12:00:00.000Z', pending_run_id: null, retry_count: 0};
  assert.equal(getTaskRunId(task), 'task-3:2026-11-08T12:00:00.000Z');
});
