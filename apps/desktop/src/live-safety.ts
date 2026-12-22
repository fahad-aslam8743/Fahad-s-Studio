const consequentialBrowserAction = /\b(send|submit|post|publish|share|buy|purchase|checkout|pay|payment|place order|confirm order|delete|remove|disconnect|revoke|transfer|withdraw|sign out|log out|logout|cancel subscription|book now|apply now|upload|download|save|update|apply|create|invite|accept|decline|install|enable|disable|subscribe|unsubscribe|reset|close account|delete account|change password)\b/i;
// These labels are deliberately treated as consequential in live mode. A generic
// "OK" or "Continue" button can be the last step of a destructive or external flow.
const ambiguousCommitAction = /\b(yes|ok|okay|confirm|confirmed|approve|approved|authorize|authorise|allow|continue|proceed|finish|finalize|complete|place order|send now|submit now|pay now)\b/i;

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
  // A semantic "OK/Yes/Continue" may be the commit button in a payment, publish,
  // delete or permission flow. Require an explicit one-shot approval rather than
  // relying on labels that happen to contain "submit" or "delete".
  if (name === 'browser_click') return needsActionConfirmation(name, args) || ambiguousCommitAction.test(String(args?.target || ''));
  if (name === 'ui_click_button') return needsActionConfirmation(name, args) || ambiguousCommitAction.test(String(args?.name || ''));
  if (name === 'window_control' && String(args?.action || '').toLowerCase() === 'close') return true;
  if (name === 'browser_nav' && String(args?.action || '').toLowerCase() === 'close_tab') return true;
  if (name === 'computer_keyboard') {
    const action = String(args?.action || '').toLowerCase();
    const key = String(args?.key || '').trim().toLowerCase().replace(/\s+/g, '');
    if (action === 'press' && ['delete', 'del'].includes(key)) return true;
    if (action === 'hotkey' && /^(shift\+delete|shift\+del|ctrl\+s|ctrl\+x|ctrl\+w|ctrl\+shift\+w|ctrl\+enter|alt\+f4)$/i.test(key)) return true;
  }
  return needsActionConfirmation(name, args);
}
