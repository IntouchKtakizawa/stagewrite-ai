import { describe, expect, it } from 'vitest';
import { browserOf, wayBack } from './allow';

const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', WEBKIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const CHROME = `${MAC} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36`, SAFARI = `${MAC} ${WEBKIT} Version/26.0 Safari/605.1.15`;

describe('the way back after a refusal', () => {
  it.each([
    [CHROME, 0, 'chrome'], [`${CHROME} Edg/146.0.0.0`, 0, 'edge'], [SAFARI, 0, 'safari'], [SAFARI, 5, 'ios'],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) ${WEBKIT} CriOS/146.0 Mobile Safari/604.1`, 5, 'ios'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 0, 'firefox'],
    ['Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Mobile Safari/537.36', 5, 'android'],
  ])('knows %s with %i touches', (ua, touches, is) => expect(browserOf(ua, touches)).toBe(is));
  it('leads to the settings of the system when it is the system that refuses', () => {
    expect(wayBack('site', CHROME)[0]).toContain('address bar');
    expect(wayBack('system', CHROME)[0]).toContain('System Settings');
    expect(wayBack('system', CHROME.replace('Macintosh; Intel Mac OS X 10_15_7', 'Windows NT 10.0; Win64; x64'))[0]).toContain('Windows');
  });
});
