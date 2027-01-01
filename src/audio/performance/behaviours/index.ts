// How each family of instruments is played. One file for each, and nothing else has to know about it.
import type { Family } from '../../library/types';
import type { Behaviour } from '../types';
import { guitar } from './guitar';
import { ukulele } from './ukulele';
import { bass } from './bass';
import { piano } from './piano';
import { keys } from './keys';
import { organ } from './organ';
import { mallet } from './mallet';
import { bell } from './bell';
import { harp } from './harp';
import { strings } from './strings';
import { brass } from './brass';
import { woodwind } from './woodwind';
import { drums } from './drums';
import { percussion } from './percussion';
import { electronic } from './electronic';

export const BEHAVIOURS: Readonly<Record<Family, Behaviour>> = { guitar, ukulele, bass, piano, keys, organ, mallet, bell, harp, strings, brass, woodwind, drums, percussion, electronic };
