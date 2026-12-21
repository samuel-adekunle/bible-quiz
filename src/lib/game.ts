export const TIMER_DURATION = 12;
export const DEFAULT_QUESTION_COUNT = 10;
export const ROOM_CODE_LENGTH = 4;
export const QUESTION_COUNT_PRESETS = [5, 10, 20] as const;

const ROOM_CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ROOM_CODE_RE = /^[0-9A-Z]{4}$/;

export function isValidRoomCode(code: string): boolean {
  return ROOM_CODE_RE.test(code);
}

export interface Question {
  question: string;
  source: string;
  options: readonly (string | number)[];
  answer: number;
  categories?: readonly string[];
}

export type GameStatus =
  | 'lobby'
  | 'question'
  | 'answer'
  | 'round_leaderboard'
  | 'leaderboard';

export interface Player {
  name: string;
  score: number;
  previousScore?: number;
}

export interface Spectator {
  name: string;
}

export interface AnswerSubmission {
  answer: number;
  lockedInAt: number;
  elapsed?: number;
}

export interface GameState {
  status: GameStatus;
  hostUid?: string;
  currentQuestionIndex: number;
  questions?: number[];
  createdAt?: number;
  timerStartedAt?: number;
  players?: Record<string, Player>;
  spectators?: Record<string, Spectator>;
  answers?: Record<string, AnswerSubmission>;
}

export function isGameHost(
  state: Pick<GameState, 'hostUid'> | null | undefined,
  uid: string,
): boolean {
  return Boolean(state && uid && state.hostUid === uid);
}

export interface RankedPlayer {
  id: string;
  name: string;
  score: number;
  previousScore: number;
  movement: number;
  pointsEarned: number;
}

export function calculatePoints(elapsed: number): number {
  const remaining = TIMER_DURATION - elapsed;
  if (remaining >= 10) {
    return 1000;
  }
  return Math.max(0, Math.round(remaining * 100));
}

export function selectRandomQuestionIndices(
  total: number,
  count: number,
  rng: () => number = Math.random,
): number[] {
  const safeCount = Math.max(0, Math.min(count, total));
  const indices = Array.from({ length: total }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices.slice(0, safeCount);
}

export function resolveQuestionIndex(
  questions: readonly number[] | undefined,
  currentQuestionIndex: number,
): number {
  if (!questions || questions.length === 0) {
    return 0;
  }
  return questions[currentQuestionIndex] ?? 0;
}

export function buildTimeUpUpdates(
  code: string,
  latestState: GameState,
  questions: readonly Question[],
): Record<string, GameStatus | number> {
  const idx = resolveQuestionIndex(latestState.questions, latestState.currentQuestionIndex);
  const currentQ = questions[idx];
  const updates: Record<string, GameStatus | number> = {
    [`games/${code}/status`]: 'answer',
  };

  const playersMap = latestState.players ?? {};
  for (const [pId, player] of Object.entries(playersMap)) {
    updates[`games/${code}/players/${pId}/previousScore`] = player.score || 0;
  }

  if (currentQ && latestState.answers) {
    for (const [pId, answerData] of Object.entries(latestState.answers)) {
      if (!Object.hasOwn(playersMap, pId)) {
        continue;
      }
      if (answerData.answer === currentQ.answer) {
        const elapsed = answerData.elapsed !== undefined ? answerData.elapsed : TIMER_DURATION;
        const points = calculatePoints(elapsed);
        const currentScore = playersMap[pId]?.score || 0;
        updates[`games/${code}/players/${pId}/score`] = currentScore + points;
      }
    }
  }

  return updates;
}

export function rankPlayers(
  players: Readonly<Record<string, Player>> | undefined,
): RankedPlayer[] {
  const entries = Object.entries(players ?? {}).map(([id, player]) => ({
    id,
    name: player.name,
    score: player.score,
    previousScore: player.previousScore ?? 0,
  }));

  const prevRankById = new Map<string, number>();
  [...entries]
    .sort((a, b) => b.previousScore - a.previousScore || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .forEach((player, index) => {
      prevRankById.set(player.id, index);
    });

  return entries
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((player, index) => {
      const prevRank = prevRankById.get(player.id) ?? index;
      return {
        ...player,
        movement: prevRank - index,
        pointsEarned: player.score - player.previousScore,
      };
    });
}

export function generateRoomCode(rng: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function generatePlayerId(rng: () => number = Math.random): string {
  return `p_${rng().toString(36).slice(2, 11)}`;
}
