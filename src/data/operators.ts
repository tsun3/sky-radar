import type { Aircraft } from '../types';

/**
 * Government and military operators: 海上保安庁, the three branches of the
 * Self-Defense Forces, US forces, police, fire departments, doctor helicopters
 * and other government aircraft.
 */
export type OperatorKind =
  | 'jcg'
  | 'jasdf'
  | 'jgsdf'
  | 'jmsdf'
  /** Self-Defense Forces, branch unknown. */
  | 'jsdf'
  | 'usmil'
  | 'police'
  | 'fire'
  | 'doctor'
  | 'gov';

/** A body within an operator, shown instead of the operator when known (警視庁, 東京消防庁…). */
export type OperatorUnit = 'mpd' | 'wakayama' | 'tfd' | 'kyoto' | 'kitakyushu' | 'jcab' | 'govjet';

export interface Operator {
  kind: OperatorKind;
  unit?: OperatorUnit;
}

export const MIL_KINDS: ReadonlySet<OperatorKind> = new Set(['jasdf', 'jgsdf', 'jmsdf', 'jsdf', 'usmil']);
export const PUBLIC_KINDS: ReadonlySet<OperatorKind> = new Set(['jcg', 'police', 'fire', 'doctor', 'gov']);

/*
 * Japanese aircraft by ICAO address, from plane-alert-db
 * (https://github.com/sdr-enthusiasts/plane-alert-db), © SDR-Enthusiasts,
 * Ramon F. Kolb and contributors, made available under the Open Database
 * License 1.0 (https://opendatacommons.org/licenses/odbl/1.0/); its contents
 * under the Database Contents License 1.0. This table is a derived database:
 * the Japanese entries of plane-alert-db.csv (December 2026), with operators
 * mapped to the kinds above. It is likewise available under the ODbL 1.0.
 */
const TABLE = `
doctor: 8404fd 840891 862cb8 863aec 863b07
fire/kitakyushu: 845bf6
fire/kyoto: 8408f7
fire/tfd: 845e9c 845eae 846b07 84c3dd 85209f 8623d6
gov: 86346f
gov/jcab: 840120 840142 8403a4 8403e8
jasdf: 87cc01 87cc08 87cc0a 87cc0b 87cc10 87cc20 87cc23 87cc31 87cc38 87cc40 87cc49 87cc4a
  87cd01 87cd02 87cd03 87cd04 87cd20 87cd21 87cd22 87cd2e 87cd2f
jasdf/govjet: 87c002 87c003
jcg: 847694 8476b6 8476d8 8476fa 85c0f2 85c114 85da42 85da64 85da86 85daa8 85daca 8633e2
  86346c 8634f3 863755 863756 863848 86386a 86388c 863ae8 863aee 863b10 863b32 863b54
  863b76 863b98 863bba 867baa 867bcc 867bee 867c10 867c32 867c54 867c76 867c99 867cba
  86e3e4 86e406 86e428 86e44a 86e46c 86e48e 86e4b0 86e4d2 86e756 86e779 86ef1f 86ef20
  8728de 872922 872944 872ba6 872bc9 872bea 872c0c 872c2e 872c50 872c72 872c94 872cb6
  872cd8 872f3a 872f5d 873a5c 873a7e 873d8a 873dac 873dce 873df0 873e12 873e34 873e56
  873e78 873ebc 87411e 874140 874162 874184 8741a6 8741c8 8741ea 87420c
jgsdf: 87c40c 87c40d 87c40e 87c40f 87c410 87c411 87c412 87c413 87c414 87c415 87c416 87c41a
  87c41b 87c41c
jmsdf: 87c31d 87c83d
police: 840585 84065d 840901 840961 840d3d 841059 845c57 845d6f 845d71 845d73 845d77 845d7a
  845ebd 846359 8465cb 8466ed 846705 846a81 846de5 84bac6 8516e9 856b17 8630d3 863775
  863777 863b2a 86d035 872d2d 873455
police/mpd: 845fc5 8510f6 8521a5 852539
police/wakayama: 8403a7 840dfd
`;

/** Aircraft added by hand (ICAO address → operator), e.g. registrations sent in by users. */
const EXTRA: Readonly<Record<string, string>> = {};

function parseTable(text: string): Map<string, Operator> {
  const map = new Map<string, Operator>();
  let current: Operator | null = null;
  for (const token of text.split(/\s+/)) {
    if (!token) continue;
    if (token.endsWith(':')) {
      const [kind, unit] = token.slice(0, -1).split('/') as [OperatorKind, OperatorUnit | undefined];
      current = unit ? { kind, unit } : { kind };
    } else if (current) {
      map.set(token, current);
    }
  }
  return map;
}

const BY_HEX = parseTable(TABLE);
for (const [hex, code] of Object.entries(EXTRA)) {
  const [kind, unit] = code.split('/') as [OperatorKind, OperatorUnit | undefined];
  BY_HEX.set(hex, unit ? { kind, unit } : { kind });
}

/** Number of aircraft in the table. */
export const OPERATOR_TABLE_SIZE = BY_HEX.size;

/** ICAO addresses allocated to Japan. */
export function isJapaneseHex(hex: string): boolean {
  const n = parseInt(hex, 16);
  return n >= 0x840000 && n <= 0x87ffff;
}

/** US addresses above the civil N-number block (ADF7C8–AFFFFF): US military. */
export function isUsMilitaryHex(hex: string): boolean {
  const n = parseInt(hex, 16);
  return n >= 0xadf7c8 && n <= 0xafffff;
}

/**
 * Branch of the Self-Defense Forces by serial: the Air SDF writes "NN-NNNN",
 * the Ground SDF five digits, the Maritime SDF four. Only meaningful for
 * Japanese addresses (US serials also look like "NN-NNNN").
 */
export function jsdfBranch(reg: string | undefined): OperatorKind | null {
  if (!reg) return null;
  if (/^\d{2}-\d{4}$/.test(reg)) return 'jasdf';
  if (/^\d{5}$/.test(reg)) return 'jgsdf';
  if (/^\d{4}$/.test(reg)) return 'jmsdf';
  return null;
}

function lookup(a: Aircraft): Operator | null {
  if (a.hex.startsWith('~')) return null;
  const known = BY_HEX.get(a.hex);
  if (known) return known;
  if (isJapaneseHex(a.hex)) {
    const branch = jsdfBranch(a.reg);
    if (branch) return { kind: branch };
    // A Japanese address flagged as military: Self-Defense Forces.
    if ((a.dbFlags & 1) !== 0) return { kind: 'jsdf' };
    return null;
  }
  if (isUsMilitaryHex(a.hex)) return { kind: 'usmil' };
  return null;
}

const cache = new WeakMap<Aircraft, Operator | null>();

/** Government or military operator of an aircraft, when it can be told. */
export function operatorOf(a: Aircraft): Operator | null {
  let op = cache.get(a);
  if (op === undefined) {
    op = lookup(a);
    cache.set(a, op);
  }
  return op;
}
