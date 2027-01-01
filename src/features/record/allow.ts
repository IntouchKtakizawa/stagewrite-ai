// The way back after the microphone was refused. Browsers ask only once and then remember the answer, so asking
// again does nothing until the user has changed it, and each browser keeps that in another place.
export type Browser = 'ios' | 'android' | 'firefox' | 'safari' | 'edge' | 'chrome';

/** An iPad says that it is a Mac, but no Mac has a touch screen. */
export function browserOf(ua: string, touches = 0): Browser {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touches > 1)) return 'ios';
  if (/Android/.test(ua)) return /Firefox/.test(ua) ? 'firefox' : 'android';
  if (/Firefox/.test(ua)) return 'firefox';
  if (/Edg\//.test(ua)) return 'edge';
  return /Chrome|Chromium/.test(ua) ? 'chrome' : 'safari';
}

const SITE: Record<Browser, string[]> = {
  chrome: ['Click the icon at the left end of the address bar.', 'Turn Microphone on.', 'Come back here and try again.'],
  edge: ['Click the lock at the left end of the address bar.', 'Open the permissions for this site and set Microphone to Allow.', 'Come back here and try again.'],
  firefox: ['Click the crossed-out microphone in the address bar.', 'Clear the block next to "Use the Microphone".', 'Try again here, and choose Allow when Firefox asks.'],
  safari: ['Open the Safari menu and choose Settings for this website.', 'Set Microphone to Allow.', 'Come back here and try again.'],
  ios: ['Tap the button at the left end of the address bar and open the website settings.', 'Set Microphone to Allow. If StageWrite is on the Home Screen, close it and open it again.', 'Come back here and try again. If that does not help, look in the Settings app under Privacy, Microphone.'],
  android: ['Tap the icon at the left end of the address bar, then Permissions.', 'Turn Microphone on.', 'Come back here and try again.'],
};
function system(ua: string, b: Browser): string[] {
  const again = 'Close the browser completely, open it again and try once more.';
  if (b === 'ios') return ['Open the Settings app, then Privacy, then Microphone.', 'Turn it on for the browser.', 'Come back here and try again.'];
  if (b === 'android') return ['Open the Settings app of the phone and find the browser under Apps.', 'Allow the microphone under Permissions.', 'Come back here and try again.'];
  if (/Macintosh/.test(ua)) return ['Open System Settings, then Privacy & Security, then Microphone.', 'Turn it on for the browser.', again];
  if (/Windows/.test(ua)) return ['Open the Windows settings, then Privacy, then Microphone.', 'Let desktop apps use the microphone.', again];
  return ['Allow the microphone for the browser in the settings of the system.', again];
}
export function wayBack(refused: 'site' | 'system', ua: string, touches = 0): string[] {
  const b = browserOf(ua, touches);
  return refused === 'system' ? system(ua, b) : SITE[b];
}
