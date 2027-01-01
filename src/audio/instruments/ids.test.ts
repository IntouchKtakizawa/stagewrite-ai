// The ids of built-in sounds are written into songs, and those of loops into favourites. This is every one that was ever given
// out: one that is added goes in here, and none is ever taken out or renamed, because the songs that hold it would change.
import { describe, expect, it } from 'vitest';
import { STARTER } from '../loops/starter';
import { KITS } from './kits';
import { PRESETS } from './presets';

const words = (s: string) => s.trim().split(/\s+/);
const SOUNDS = words(`
  piano-concert piano-warm piano-upright piano-felt piano-honky piano-tack piano-staccato piano-glassy piano-tape piano-drone piano-dust piano-night piano-dance ep-tine ep-bark ep-mellow
  ep-reed ep-glass ep-ballad ep-hollow ep-bell-keys ep-wah ep-lofi ep-phase ep-toy ep-dust ep-silk ep-velvet harpsi-single harpsi-lute harpsi-double clav-funk clav-wah clav-dirty clavichord
  celesta music-box music-box-old toy-piano tine-bells organ-full organ-jazz organ-perc organ-dirty organ-combo organ-combo-thin organ-pipe organ-cathedral organ-flutes organ-reeds
  organ-theatre organ-house organ-nineties harmonium accordion melodica keys-poly keys-square keys-digital keys-house-stab keys-choir-piano keys-chip chords-future chords-future-soft
  chords-deep chords-neon gtr-nylon gtr-nylon-bright gtr-steel gtr-steel-soft gtr-twelve gtr-parlour ukulele mandolin banjo gtr-resonator gtr-dust gtr-clean gtr-neck gtr-twang gtr-jazzbox
  gtr-funk gtr-palm gtr-tremolo gtr-chorus gtr-wah gtr-crunch gtr-lead gtr-heavy gtr-fuzz gtr-swell gtr-harmonics gtr-baritone sitar koto shamisen oud lute pipa bouzouki bass-finger bass-pick
  bass-slap bass-mute bass-fretless bass-upright bass-upright-slap bass-fuzz bass-metal bass-acoustic-gtr bass-dust bass-sub bass-sub-warm bass-boom bass-boom-dirty bass-boom-deep
  bass-boom-short bass-boom-bright bass-boom-slide bass-boom-clean bass-boom-punch bass-boom-knock bass-boom-fuzz bass-boom-tear bass-boom-hold bass-boom-stub bass-boom-warm bass-sub-octave
  bass-sub-short bass-deep bass-rumble bass-hard bass-neon bass-silk bass-round bass-funk-synth bass-acid-saw bass-acid-square bass-pulse bass-wide bass-reese bass-reese-notch bass-wobble
  bass-growl bass-grit bass-house bass-garage bass-techno bass-trance bass-chip bass-pwm bass-noise bass-three-osc bass-rubber bass-rave bass-fm-solid bass-fm-slap bass-fm-wood bass-fm-metal
  bass-fm-growl bass-fm-hollow bass-fm-donk bass-piano bass-tines bass-log strings-ensemble strings-warm strings-bright strings-short strings-pluck strings-tremolo strings-muted
  strings-machine strings-swell strings-low strings-spiccato strings-octaves strings-marcato strings-dust strings-night violin viola cello contrabass fiddle erhu trumpet trumpet-muted
  trombone horn tuba brass-section brass-stab brass-film brass-swell brass-eighties brass-fall brass-neon brass-dust brass-menace flute flute-alto piccolo recorder oboe cor-anglais clarinet
  clarinet-bass bassoon sax-tenor sax-soprano pan-flute shakuhachi ocarina whistle bagpipe flute-dust choir-ah choir-oo choir-ee choir-change choir-boys choir-low voice-solo choir-stab
  choir-night voice-cut harp harp-celtic psaltery fm-strings fm-brass fm-flute timpani timpani-hard lead-saw lead-square lead-super lead-super-dark lead-solo lead-whistle lead-saw-high
  lead-chip-pulse lead-chip-arp lead-resonant lead-scream lead-octave lead-fifth lead-voice lead-brassy lead-digital lead-sync lead-soft lead-rave lead-theremin lead-buzz lead-neon lead-silk
  lead-gloss lead-future lead-hoover lead-acid lead-fm-bite lead-fm-clean lead-fm-scream pad-warm pad-glass pad-super pad-sweep pad-voices pad-hollow pad-air pad-space pad-fifths pad-pulse
  pad-polar pad-tape pad-dark pad-gate pad-notch pad-tremble pad-rise pad-organ pad-nylon pad-night pad-neon pad-silk pad-dust pad-haze pad-gloss pad-fm-breathe pad-fm-metal pad-fm-bells
  pluck-saw pluck-square pluck-tropical pluck-resonant pluck-trance pluck-glass pluck-chip pluck-comb pluck-reversed pluck-wood pluck-night pluck-drill pluck-future pluck-click arp-neon
  arp-crystal arp-dark arp-dust arp-silk pluck-fm-soft pluck-fm-ping pluck-fm-kalimba pluck-fm-string stab-techno stab-rave stab-synthwave stab-minor stab-hard stab-orchestra fx-wind fx-riser
  fx-zap fx-robot fx-faller fx-impact fx-drop fx-sweep fx-siren fx-sonar fx-surf fx-static fx-riser-noise fx-riser-pulse fx-fall-noise fx-tape-stop fx-swell fx-hit-hard fx-hit-far fx-hiss
  fx-room fx-rain fx-glitch bowl-drone glass-harp marimba marimba-hard marimba-bass vibraphone vibraphone-dry vibraphone-bowed xylophone glockenspiel kalimba kalimba-buzz steel-pan log-drum
  balafon gamelan gamelan-low dulcimer cimbalom perc-taiko perc-hand-drum perc-temple perc-pipe tubular-bells church-bell hand-bells singing-bowl glass-bells gong bell-dust bell-fm
  bell-fm-ice bell-fm-dark bell-fm-alarm bell-night bell-haunt bell-tiny bell-neon perc-fm-block perc-fm-tom
`);
/** Kit, then its pieces with the key each is on. */
const DRUMS = words(`
  studio: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 bell@53 tamb@54 cowbell@56
  rock: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 bell@53 cowbell@56 crash2@57
  brushes: kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 bell@53 shaker@70
  seventies: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 tamb@54 cowbell@56
  deepboom: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 cowbell@56 congaM@62 congaH@63 congaL@64 shaker@70
  claves@75
  house: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 tamb@54 shaker@70
  dusty: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 tamb@54 shaker@70
  trap: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 cowbell@56 shaker@70 triM@80 tri@81
  techno: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 cowbell@56 shaker@70
  gated: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 tamb@54 cowbell@56
  electro: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 cowbell@56
  chip: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomM@45 open@46 tomH@48 crash@49 ride@51 cowbell@56
  industrial: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomM@45 open@46 tomH@48 crash@49 ride@51 cowbell@56
  hands: kick@36 snare@38 clap@39 tamb@54 cowbell@56 bongoH@60 bongoL@61 congaM@62 congaH@63 congaL@64 timbH@65 timbL@66 agogoH@67 agogoL@68 cabasa@69 shaker@70 claves@75 woodH@76 woodL@77
  triM@80 tri@81
  orchestra: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 tomL@43 tomM@45 tomH@48 crash@49 ride@51 bell@53 tamb@54 crash2@57 claves@75 woodH@76 woodL@77 triM@80 tri@81
  drill: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 shaker@70 snare3@88 rim2@90 hat2@91 perc@93 perc2@94
  hardtrap: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 cowbell@56 triM@80 snare3@88 clap2@89 hat2@91 perc@93
  boombap: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 tamb@54 cowbell@56 snare3@88 hat2@91 perc@93 crackle@95
  lofi: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 shaker@70 rim2@90 hat2@91 snap@92 crackle@95 hiss@96
  rnb: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 shaker@70 clap2@89 rim2@90 hat2@91 snap@92 perc@93
  deephouse: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 shaker@70 rim2@90 hat2@91 snap@92 perc@93 perc2@94
  hardtechno: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 cowbell@56 hat2@91 perc@93 boom@101
  synthwave: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 tomM@45 open@46 tomH@48 crash@49 ride@51 tamb@54 cowbell@56 snare3@88 perc@93
  glitch: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 hat2@91 snap@92 perc@93 stutter@105
  festival: kick2@35 kick@36 rim@37 snare@38 clap@39 snare2@40 tomF@41 hat@42 tomL@43 pedal@44 open@46 tomH@48 crash@49 ride@51 shaker@70 snare3@88 hat2@91 impact@100
  motion: kick@36 snare@38 clap@39 open@46 crash@49 crackle@95 hiss@96 riser@97 fall@98 swell@99 impact@100 boom@101 sweep@102 rain@103 wind@104 stutter@105
`);
const LOOPS = words(`
  d-pop d-pop-four d-rock d-rock-half d-boombap d-trap d-lofi d-house d-techno d-funk d-brush d-electro d-drill d-drill-bounce d-trap-hard d-trap-roll d-boombap-crunch d-lofi-dust
  d-house-deep d-house-jack d-edm d-techno-hard d-synthwave d-rnb d-hyper p-congas p-shaker p-clave p-tamb p-bongos p-wood b-pop b-rock b-trap b-lofi b-house b-techno b-funk b-ballad b-drill
  b-trap-hard b-boombap b-house-deep b-techno-hard b-synthwave b-rnb b-edm c-pop c-rock c-lofi c-house c-trap c-funk c-ballad c-techno c-drill c-boombap c-house-deep c-techno-hard c-synthwave
  c-rnb c-future m-pop m-rock m-lofi m-house m-trap m-funk m-ballad m-chip m-drill m-trap-bell m-boombap m-synthwave m-synthwave-lead m-rnb m-house-deep m-techno-hard m-future s-kick
  s-kick-house s-kick-rock s-snare s-snare-gated s-clap s-rim s-hat s-open s-crash s-riser s-impact s-sweep s-zap s-kick-drill s-kick-hard s-snare-crunch s-snare-hard s-snap s-hat-tight s-808
  s-swell s-fall s-tape-stop s-boom s-crackle s-rain s-riser-noise
`);

describe('ids that songs hold', () => {
  it('are all still there, and all of them are written down here', () => {
    expect(PRESETS.map((p) => p.id).sort()).toEqual([...SOUNDS].sort());
    expect(KITS.flatMap((k) => [`${k.id}:`, ...k.pieces.map((p) => `${p.key.slice(k.id.length + 1)}@${p.note}`)])).toEqual(DRUMS);
    expect(STARTER.map((l) => l.id).sort()).toEqual([...LOOPS].sort());
  });
  it('are given out once', () => { for (const list of [SOUNDS, LOOPS, KITS.flatMap((k) => k.pieces.map((p) => p.key))]) expect(new Set(list).size).toBe(list.length); });
});
