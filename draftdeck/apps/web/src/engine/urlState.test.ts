import { describe, expect, it } from 'vitest';
import type { DraftState } from '../types/draft';
import {
  MAX_BANS_PER_TEAM,
  MAX_GLOBAL_BANS,
  MAX_PICKS_PER_TEAM,
  parseDraftState,
  serializeDraftState,
} from './urlState';

const FALLBACK: DraftState = {
  mapId: 15000005,
  format: 'RANKED_1221',
  firstPickTeam: 'BLUE',
  rankTier: 'HIGH',
  preferredPlaystyles: ['POKE'],
  minPowerLevel: 11,
  hideUnderleveled: false,
  blueBans: [],
  redBans: [],
  bluePicks: [],
  redPicks: [],
  globalBans: [],
};

function makeState(overrides: Partial<DraftState> = {}): DraftState {
  return { ...FALLBACK, ...overrides };
}

describe('serializeDraftState', () => {
  it('emits the compact query params', () => {
    const search = serializeDraftState(
      makeState({
        mapId: 15000007,
        firstPickTeam: 'RED',
        rankTier: 'MID',
        blueBans: [16000015, 16000043],
        redBans: [16000015],
        bluePicks: [16000061],
        redPicks: [16000046],
      })
    );

    const params = new URLSearchParams(search);
    expect(params.get('m')).toBe('15000007');
    expect(params.get('fp')).toBe('R');
    expect(params.get('r')).toBe('MID');
    expect(params.get('f')).toBe('RANKED_1221');
    expect(params.get('bb')).toBe('16000015,16000043');
    expect(params.get('rb')).toBe('16000015');
    expect(params.get('bp')).toBe('16000061');
    expect(params.get('rp')).toBe('16000046');
    expect(params.has('gb')).toBe(false);
  });

  it('includes global bans for Esports drafts', () => {
    const search = serializeDraftState(
      makeState({ format: 'ESPORTS_GLOBAL', globalBans: [16000079, 16000042] })
    );
    expect(new URLSearchParams(search).get('gb')).toBe('16000079,16000042');
  });
});

describe('parseDraftState', () => {
  it('round-trips a full Ranked draft', () => {
    const state = makeState({
      mapId: 15000010,
      firstPickTeam: 'RED',
      rankTier: 'LOW',
      blueBans: [16000015, 16000043],
      redBans: [16000015],
      bluePicks: [16000061, 16000046],
      redPicks: [16000079],
    });

    expect(parseDraftState(`?${serializeDraftState(state)}`, FALLBACK)).toEqual(state);
  });

  it('round-trips an Esports draft including global bans', () => {
    const state = makeState({
      format: 'ESPORTS_GLOBAL',
      globalBans: [16000079, 16000042],
    });

    expect(parseDraftState(`?${serializeDraftState(state)}`, FALLBACK)).toEqual(state);
  });

  it('falls back for missing or invalid values', () => {
    expect(parseDraftState('', FALLBACK)).toEqual({
      ...FALLBACK,
      preferredPlaystyles: [...FALLBACK.preferredPlaystyles],
    });

    const parsed = parseDraftState('?m=not-a-number&fp=X&r=DIAMOND&f=WHATEVER', FALLBACK);
    expect(parsed.mapId).toBe(FALLBACK.mapId);
    expect(parsed.firstPickTeam).toBe(FALLBACK.firstPickTeam);
    expect(parsed.rankTier).toBe(FALLBACK.rankTier);
    expect(parsed.format).toBe(FALLBACK.format);
  });

  it('dedupes, rejects invalid ids, and caps list lengths', () => {
    const parsed = parseDraftState(
      '?bb=1,1,-2,abc,0,2,3,4,5&rb=7,8,9,10&bp=11,11,12,13,14&gb=20,21,22',
      FALLBACK
    );

    expect(parsed.blueBans).toEqual([1, 2, 3]);
    expect(parsed.blueBans).toHaveLength(MAX_BANS_PER_TEAM);
    expect(parsed.redBans).toEqual([7, 8, 9]);
    expect(parsed.bluePicks).toEqual([11, 12, 13]);
    expect(parsed.bluePicks).toHaveLength(MAX_PICKS_PER_TEAM);
    expect(parsed.globalBans).toEqual([]);
  });

  it('keeps global bans only for Esports and caps them at two', () => {
    const parsed = parseDraftState('?f=ESPORTS_GLOBAL&gb=20,21,22', FALLBACK);
    expect(parsed.globalBans).toHaveLength(MAX_GLOBAL_BANS);
    expect(parsed.globalBans).toEqual([20, 21]);
  });

  it('preserves cross-team duplicate bans', () => {
    const parsed = parseDraftState('?bb=5,6&rb=5,6', FALLBACK);
    expect(parsed.blueBans).toEqual([5, 6]);
    expect(parsed.redBans).toEqual([5, 6]);
  });

  it('drops picks that collide with bans or other picks', () => {
    const parsed = parseDraftState(
      '?bb=5&rb=6&bp=5,6,7,7&rp=7,8,9',
      FALLBACK
    );

    expect(parsed.bluePicks).toEqual([7]);
    expect(parsed.redPicks).toEqual([8, 9]);
  });

  it('drops global bans that collide with set bans', () => {
    const parsed = parseDraftState(
      '?f=ESPORTS_GLOBAL&bb=5&rb=6&gb=5,6,7',
      FALLBACK
    );
    expect(parsed.globalBans).toEqual([7]);
  });
});
