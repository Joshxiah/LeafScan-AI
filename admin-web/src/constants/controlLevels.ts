/**
 * The IPM "ladder" a treatment recommendation belongs to - how
 * severe an infection it is meant for. Colour coding matches the
 * mobile app: green -> yellow -> orange -> red as the infection (and
 * the danger of the remedy) gets worse.
 */

import type { ControlLevel } from '../types';

export interface ControlLevelInfo {
  level: ControlLevel;
  step: number;
  label: string;
  /** When to use it. */
  when: string;
  /** The same level name and "when" as the farmer sees them in Cebuano (mobile translations.ts). */
  labelCeb: string;
  whenCeb: string;
  color: string;
  /** Soft background for badges. */
  tint: string;
}

export const CONTROL_LEVELS: ControlLevelInfo[] = [
  {
    level: 'prevention',
    step: 1,
    label: 'Prevention',
    when: 'Before planting - resistant varieties',
    labelCeb: 'Paglikay',
    whenCeb: 'Sa dili pa magtanom - pilia ang lig-on nga barayti',
    color: '#2a9d4b',
    tint: '#e6f5ea',
  },
  {
    level: 'cultural',
    step: 2,
    label: 'Cultural',
    when: 'Good farm practices - rotation, residue, plant health',
    labelCeb: 'Kultural',
    whenCeb: 'Maayong pamaagi sa pag-uma - pag puli-puli sa tanom, limpyo nga uma, gilay-on',
    color: '#c99a00',
    tint: '#fff6d6',
  },
  {
    level: 'monitoring',
    step: 3,
    label: 'Monitoring',
    when: 'Regular field checks to catch it early',
    labelCeb: 'Pag monitor',
    whenCeb: 'Susiha kanunay ang uma aron sayo makit-an',
    color: '#e8761a',
    tint: '#ffeedd',
  },
  {
    level: 'chemical',
    step: 4,
    label: 'Chemical',
    when: 'If it spreads - FPA-registered fungicide only; poisonous, wear full PPE and follow the label; never mix pesticides',
    labelCeb: 'Kemikal',
    whenCeb: 'Kung nagkaylap gihapon - fungicide nga rehistrado sa FPA lang',
    color: '#d64545',
    tint: '#fbeaea',
  },
  {
    level: 'planning',
    step: 5,
    label: 'Long-term planning',
    when: 'Plan ahead - crop insurance (PCIC)',
    labelCeb: 'Dugay nga Pagplano',
    whenCeb: 'Pagplano sa unahan - insurance sa tanom',
    color: '#3b6fb6',
    tint: '#e8f0fb',
  },
];

export const CONTROL_LEVEL_BY_KEY = Object.fromEntries(
  CONTROL_LEVELS.map((info) => [info.level, info])
) as Record<ControlLevel, ControlLevelInfo>;
