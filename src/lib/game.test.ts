import { describe, expect, test } from 'bun:test';
import {
  buildTimeUpUpdates,
  calculatePoints,
  generatePlayerId,
  generateRoomCode,
  isGameHost,
  isValidRoomCode,
  rankPlayers,
  resolveQuestionIndex,
  ROOM_CODE_LENGTH,
  selectRandomQuestionIndices,
  TIMER_DURATION,
  type GameState,
  type Question,
} from './game';

describe('calculatePoints', () => {
  test('awards max 1000 points for answers within first 2 seconds', () => {
    expect(calculatePoints(0)).toBe(1000);
    expect(calculatePoints(1.5)).toBe(1000);
    expect(calculatePoints(2)).toBe(1000);
  });

  test('scales linearly down to 0 after 2 seconds', () => {
    expect(calculatePoints(3)).toBe(900);
    expect(calculatePoints(5)).toBe(700);
    expect(calculatePoints(11.5)).toBe(50);
    expect(calculatePoints(TIMER_DURATION)).toBe(0);
    expect(calculatePoints(15)).toBe(0);
  });
});

describe('selectRandomQuestionIndices', () => {
  test('returns unique indices within range', () => {
    let seed = 0.25;
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    const picked = selectRandomQuestionIndices(20, 10, rng);
    expect(picked).toHaveLength(10);
    expect(new Set(picked).size).toBe(10);
    expect(picked.every((i) => i >= 0 && i < 20)).toBe(true);
  });

  test('clamps count to total available questions', () => {
    expect(selectRandomQuestionIndices(4, 10, () => 0.1)).toHaveLength(4);
    expect(selectRandomQuestionIndices(4, -2, () => 0.1)).toHaveLength(0);
  });
});

describe('resolveQuestionIndex', () => {
  test('returns mapped question index or falls back to 0', () => {
    expect(resolveQuestionIndex([12, 45, 7], 1)).toBe(45);
    expect(resolveQuestionIndex([12, 45], 5)).toBe(0);
    expect(resolveQuestionIndex([], 2)).toBe(0);
    expect(resolveQuestionIndex(undefined, 0)).toBe(0);
  });
});

describe('buildTimeUpUpdates', () => {
  const sampleQuestions: Question[] = [
    {
      question: 'Sample?',
      source: 'Genesis 1:1',
      options: ['A', 'B', 'C', 'D'],
      answer: 2,
    },
  ];

  test('sets answer status, snapshots previousScore, and awards points for correct answers', () => {
    const state: GameState = {
      status: 'question',
      currentQuestionIndex: 0,
      questions: [0],
      players: {
        p1: { name: 'Alice', score: 500 },
        p2: { name: 'Bob', score: 300 },
        p3: { name: 'Eve', score: 100 },
      },
      answers: {
        p1: { answer: 2, lockedInAt: 1000, elapsed: 1 },
        p2: { answer: 1, lockedInAt: 1000, elapsed: 1 },
        p3: { answer: 2, lockedInAt: 1000, elapsed: 4 },
      },
    };

    const updates = buildTimeUpUpdates('ABCD', state, sampleQuestions);
    expect(updates).toEqual({
      'games/ABCD/status': 'answer',
      'games/ABCD/players/p1/previousScore': 500,
      'games/ABCD/players/p2/previousScore': 300,
      'games/ABCD/players/p3/previousScore': 100,
      'games/ABCD/players/p1/score': 1500,
      'games/ABCD/players/p3/score': 900,
    });
  });

  test('treats missing elapsed time as full timer duration (0 points)', () => {
    const state: GameState = {
      status: 'question',
      currentQuestionIndex: 0,
      questions: [0],
      players: { p1: { name: 'Alice', score: 200 } },
      answers: { p1: { answer: 2, lockedInAt: 1000 } },
    };

    const updates = buildTimeUpUpdates('ROOM', state, sampleQuestions);
    expect(updates['games/ROOM/players/p1/score']).toBe(200);
  });

  test('skips answers from departed players missing from playersMap', () => {
    const state: GameState = {
      status: 'question',
      hostUid: 'host-uid-1',
      currentQuestionIndex: 0,
      questions: [0],
      players: { p1: { name: 'Alice', score: 200 } },
      answers: {
        p1: { answer: 2, lockedInAt: 1000, elapsed: 1 },
        ghost: { answer: 2, lockedInAt: 1000, elapsed: 1 },
      },
    };

    const updates = buildTimeUpUpdates('ROOM', state, sampleQuestions);
    expect(updates['games/ROOM/players/ghost/score']).toBeUndefined();
    expect(updates['games/ROOM/hostUid']).toBeUndefined();
    expect(updates['games/ROOM/players/p1/score']).toBe(1200);
  });

  test('isGameHost matches only the exact room hostUid', () => {
    expect(isGameHost({ hostUid: 'uid_host' }, 'uid_host')).toBe(true);
    expect(isGameHost({ hostUid: 'uid_host' }, 'uid_guest')).toBe(false);
    expect(isGameHost({ hostUid: 'uid_host' }, '')).toBe(false);
    expect(isGameHost({}, 'uid_host')).toBe(false);
    expect(isGameHost(null, 'uid_host')).toBe(false);
  });
});

describe('rankPlayers', () => {
  test('sorts by score descending and calculates movement and pointsEarned', () => {
    const ranked = rankPlayers({
      p1: { name: 'Alice', score: 900, previousScore: 800 },
      p2: { name: 'Bob', score: 1200, previousScore: 400 },
      p3: { name: 'Cara', score: 500, previousScore: 500 },
    });

    expect(ranked).toEqual([
      { id: 'p2', name: 'Bob', score: 1200, previousScore: 400, movement: 2, pointsEarned: 800 },
      { id: 'p1', name: 'Alice', score: 900, previousScore: 800, movement: -1, pointsEarned: 100 },
      { id: 'p3', name: 'Cara', score: 500, previousScore: 500, movement: -1, pointsEarned: 0 },
    ]);
  });

  test('breaks ties deterministically by name then id', () => {
    const ranked = rankPlayers({
      p2: { name: 'Zara', score: 500, previousScore: 500 },
      p3: { name: 'Aaron', score: 500, previousScore: 500 },
      p1: { name: 'Aaron', score: 500, previousScore: 500 },
    });

    expect(ranked.map((p) => p.id)).toEqual(['p1', 'p3', 'p2']);
    expect(ranked.map((p) => p.movement)).toEqual([0, 0, 0]);
  });

  test('returns empty list when players map is absent', () => {
    expect(rankPlayers(undefined)).toEqual([]);
  });
});

describe('identifiers', () => {
  test('generateRoomCode always returns fixed-length uppercase alphanumeric code', () => {
    expect(generateRoomCode(() => 0)).toBe('0000');
    const code = generateRoomCode(() => 0.99);
    expect(code).toHaveLength(ROOM_CODE_LENGTH);
    expect(code).toMatch(/^[0-9A-Z]{4}$/);
  });

  test('isValidRoomCode accepts 4-char uppercase alphanumeric codes only', () => {
    expect(isValidRoomCode('AB12')).toBe(true);
    expect(isValidRoomCode('0000')).toBe(true);
    expect(isValidRoomCode('ab12')).toBe(false);
    expect(isValidRoomCode('AB1')).toBe(false);
    expect(isValidRoomCode('AB123')).toBe(false);
    expect(isValidRoomCode('AB/2')).toBe(false);
  });

  test('generatePlayerId returns p_-prefixed identifier', () => {
    expect(generatePlayerId(() => 0.123456789)).toMatch(/^p_[0-9a-z]+$/);
  });
});
