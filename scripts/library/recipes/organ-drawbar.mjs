const NAME = 'DrawbarOrganEmulation-SFZ-20190712', pack = `https://freepats.zenvoid.org/Organ/DrawbarOrganEmulation/${NAME}.tar.xz`;
/** File, key, and the loop its maker gives in the .sfz file, in samples. */
const KEYS = [['C2', 36, 58165, 352900], ['E2', 40, 59903, 207104], ['G#2', 44, 104618, 248752], ['C3', 48, 73860, 220552], ['E3', 52, 72699, 220668], ['G#3', 56, 35211, 178240], ['C4', 60, 38804, 186173], ['E4', 64, 48435, 181760], ['G#4', 68, 54553, 204132], ['C5', 72, 50253, 197632], ['E5', 76, 49295, 195299], ['G#5', 80, 56418, 195807], ['C6', 84, 58367, 189952], ['E6', 88, 33023, 164352], ['G#6', 92, 26693, 157591], ['C7', 96, 19071, 150016]];

export default {
  rev: 1, channels: 1, even: true,
  // The maker offers nothing but this archive.
  archives: { [pack]: 'e2da18b0a4d13be7020037e18e4a719387433357e7603d0773990e794dcf5d0f' },
  files: KEYS.map(([n, midi, from, to]) => ({ url: `${pack}#${NAME}/samples/${n}.wav`, midi, ownLoop: [from, to] })),
  // Judged over two seconds, because the loudspeaker turns.
  defaults: { judge: [0.5, 2], tune: 0, highpass: 20, keepStart: true },
  info: {
    name: 'Drawbar organ (emulated)', short: 'Drawbar organ', family: 'organ', about: 'An emulated tonewheel organ with its turning loudspeaker: it was recorded from the software setBfree, not from a real organ. One setting of the drawbars.',
    tags: ['electric', 'emulated', 'gospel', 'jazz', 'rock'], range: [33, 100], home: 60, like: 'organ', gm: 16,
    limits: 'This is software that imitates an electric organ, not a recording of one.',
  },
  source: { title: 'FreePats Drawbar Organ Emulation', author: 'Roberto, for the FreePats project', url: 'https://freepats.zenvoid.org/Organ/electric-organ.html', version: '2019-07-12', licence: 'CC0-1.0', credit: 'Drawbar organ emulation by Roberto for FreePats, made with setBfree', changes: 'Evened out and stored as 16-bit FLAC.' },
  sound: { level: -10, release: 0.08, sense: 8, voices: 48 },
};
