import type { GameConfig } from '../types/game.js';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  minPlayers: 4,
  maxPlayers: 8,
  questionDurationSec: 300, // Official Oink Games 5-minute sand timer
  discussionMode: 'FLIPPED_TIMER', // Official flipped sand timer
  fixedDiscussionSec: 120,
  minDiscussionSec: 20, // Minimum floor so very quick guesses still allow discussion
  roleRevealDurationSec: 30,
  votingDurationSec: 90,
  votingMode: 'TWO_STAGE', // Official Oink Games two-stage vote (Guesser Yes/No -> Suspect)
  controlMode: 'AUTO', // AUTO | NARRATOR | MANUAL_HOST
  masterCanVote: false, // Master knows who the Insider is, so Master does not vote by default
  wordCategory: 'ALL',
};

export function sanitizeConfigUpdate(
  current: GameConfig,
  patch: Partial<GameConfig>
): GameConfig {
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, Math.round(val)));
  };

  const minPlayers = clamp(patch.minPlayers, 3, 8, current.minPlayers);
  const maxPlayers = clamp(patch.maxPlayers, Math.max(4, minPlayers), 12, current.maxPlayers);

  return {
    minPlayers,
    maxPlayers,
    questionDurationSec: clamp(patch.questionDurationSec, 5, 600, current.questionDurationSec),
    discussionMode:
      patch.discussionMode === 'FLIPPED_TIMER' || patch.discussionMode === 'FIXED'
        ? patch.discussionMode
        : current.discussionMode,
    fixedDiscussionSec: clamp(patch.fixedDiscussionSec, 5, 600, current.fixedDiscussionSec),
    minDiscussionSec: clamp(patch.minDiscussionSec, 5, 180, current.minDiscussionSec),
    roleRevealDurationSec: clamp(patch.roleRevealDurationSec, 5, 120, current.roleRevealDurationSec),
    votingDurationSec: clamp(patch.votingDurationSec, 10, 300, current.votingDurationSec),
    votingMode:
      patch.votingMode === 'TWO_STAGE' || patch.votingMode === 'DIRECT'
        ? patch.votingMode
        : current.votingMode,
    controlMode:
      patch.controlMode === 'AUTO' ||
      patch.controlMode === 'NARRATOR' ||
      patch.controlMode === 'MANUAL_HOST'
        ? patch.controlMode
        : current.controlMode,
    masterCanVote:
      typeof patch.masterCanVote === 'boolean' ? patch.masterCanVote : current.masterCanVote,
    wordCategory:
      patch.wordCategory &&
      ['ALL', 'EVERYDAY', 'FOOD', 'NATURE', 'PLACES', 'CONCEPTS', 'CUSTOM'].includes(
        patch.wordCategory
      )
        ? patch.wordCategory
        : current.wordCategory,
  };
}
