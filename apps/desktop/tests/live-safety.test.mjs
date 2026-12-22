import assert from 'node:assert/strict';
import test from 'node:test';
import {needsActionConfirmation, needsLiveActionConfirmation} from '../src/live-safety.ts';

test('consequential semantic buttons require approval', () => {
  assert.equal(needsActionConfirmation('browser_click', {target: 'Submit payment'}), true);
  assert.equal(needsActionConfirmation('ui_click_button', {name: 'Publish post'}), true);
  assert.equal(needsActionConfirmation('browser_click', {target: 'Open settings'}), false);
});

test('ambiguous final-step buttons require approval in live PC mode', () => {
  for (const label of ['OK', 'Yes', 'Confirm', 'Continue', 'Proceed', 'Authorize', 'Allow', 'Finish']) {
    assert.equal(needsLiveActionConfirmation('browser_click', {target: label}), true, label);
    assert.equal(needsLiveActionConfirmation('ui_click_button', {name: label}), true, label);
  }
  assert.equal(needsLiveActionConfirmation('browser_click', {target: 'Open Settings'}), false);
});

test('coordinate clicks require approval, navigation movement does not', () => {
  for (const action of ['click', 'double_click', 'right_click']) {
    assert.equal(needsLiveActionConfirmation('computer_mouse', {action}), true);
  }
  assert.equal(needsLiveActionConfirmation('computer_mouse', {action: 'move'}), false);
  assert.equal(needsLiveActionConfirmation('computer_mouse', {action: 'scroll'}), false);
});

test('submit and destructive keyboard shortcuts are classified correctly', () => {
  assert.equal(needsActionConfirmation('browser_press', {key: 'Enter'}), true);
  assert.equal(needsActionConfirmation('computer_keyboard', {action: 'press', key: 'Return'}), true);
  assert.equal(needsActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Ctrl+Shift+W'}), true);
  assert.equal(needsActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Alt+F4'}), true);
  assert.equal(needsActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Ctrl+A'}), false);
  assert.equal(needsLiveActionConfirmation('computer_keyboard', {action: 'press', key: 'Delete'}), true);
  assert.equal(needsLiveActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Shift+Delete'}), true);
  assert.equal(needsLiveActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Ctrl+S'}), true);
  assert.equal(needsLiveActionConfirmation('computer_keyboard', {action: 'hotkey', key: 'Ctrl+A'}), false);
});

test('closing a window or browser tab requires approval in live mode', () => {
  assert.equal(needsLiveActionConfirmation('window_control', {action: 'close'}), true);
  assert.equal(needsLiveActionConfirmation('window_control', {action: 'minimize'}), false);
  assert.equal(needsLiveActionConfirmation('browser_nav', {action: 'close_tab'}), true);
  assert.equal(needsLiveActionConfirmation('browser_nav', {action: 'back'}), false);
});
