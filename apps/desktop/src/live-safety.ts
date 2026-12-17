const consequentialBrowserAction = /\b(send|submit|post|publish|share|buy|purchase|checkout|pay|payment|place order|confirm order|delete|remove|disconnect|revoke|transfer|withdraw|sign out|log out|logout|cancel subscription|book now|apply now|upload|download|save|update|apply|create|invite|accept|decline|install|enable|disable|subscribe|unsubscribe|reset|close account|delete account|change password)\b/i;

export function needsActionConfirmation(name: string, args: any): boolean {
  if (name === 'browser_click') return consequentialBrowserAction.test(String(args?.target || ''));
  if (name === 'ui_click_button') return consequentialBrowserAction.test(String(args?.name || ''));
  if (name === 'browser_press') return ['enter', 'return'].includes(String(args?.key || '').toLowerCase());
  if (name === 'computer_mouse') return ['click', 'double_click', 'right_click'].includes(String(args?.action || '').toLowerCase());
  if (name === 'computer_keyboard') {
    const key = String(args?.key || '').toLowerCase();
    return (args?.action === 'press' && ['enter', 'return'].includes(key)) ||
      (args?.action === 'hotkey' && /^(alt\+f4|ctrl\+w|ctrl\+enter|ctrl\+shift\+w)$/i.test(key));
  }
  return false;
}

export function needsLiveActionConfirmation(name: string, args: any): boolean {
  // Coordinate-only clicks have no reliable semantic target, so treat them as consequential.
  // Pointer movement and scrolling remain prompt-free for smooth navigation.
  return needsActionConfirmation(name, args);
}
