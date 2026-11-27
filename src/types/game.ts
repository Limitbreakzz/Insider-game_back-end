export type Role = 'MASTER' | 'INSIDER' | 'COMMONER';

export type GamePhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'QUESTION'
  | 'DISCUSSION'
  | 'VOTING'
  | 'RESULT';

export type AnswerType = 'YES' | 'NO' | 'UNKNOWN' | 'CORRECT';

export type VotingMode = 'TWO_STAGE' | 'DIRECT';

export type VotingStage = 'GUESSER_VOTE' | 'SUSPECT_VOTE';

export type ControlMode = 'AUTO' | 'NARRATOR' | 'MANUAL_HOST';

export type GameOutcome = 'COMMONERS_WIN' | 'INSIDER_WIN' | 'ALL_LOSE';

export type WordCategory = 'ALL' | 'EVERYDAY' | 'FOOD' | 'NATURE' | 'PLACES' | 'CONCEPTS' | 'CUSTOM';

export interface GameConfig {
  minPlayers: number;
  maxPlayers: number;
  questionDurationSec: number;
  discussionMode: 'FLIPPED_TIMER' | 'FIXED';
  fixedDiscussionSec: number;
  minDiscussionSec: number;
  roleRevealDurationSec: number;
  votingDurationSec: number;
  votingMode: VotingMode;
  controlMode: ControlMode;
  masterCanVote: boolean;
  wordCategory: WordCategory;
}

export interface QuestionEntry {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  kind: 'QUESTION' | 'GUESS';
  answer: AnswerType | null;
  askedAt: number;
  answeredAt: number | null;
}

export interface DiscussionMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  sentAt: number;
}

export interface PublicPlayer {
  id: string;
  name: string;
  avatar?: string;
  isBot?: boolean;
  isHost: boolean;
  isConnected: boolean;
  isReady: boolean;
  /** True once roles are assigned (Master is public in Insider). Never leaks Insider/Commoner. */
  isMaster: boolean;
  /** Only populated in RESULT phase. Always undefined before RESULT. */
  role?: Role;
}

export interface TimerState {
  phase: GamePhase;
  durationSec: number;
  remainingSec: number;
  endsAt: number | null;
  /** In DISCUSSION with FLIPPED_TIMER, records how many seconds the question phase took. */
  flippedFromElapsedSec?: number;
}

export interface PublicVotingState {
  stage: VotingStage;
  guesserId: string | null;
  eligibleVoterIds: string[];
  votedPlayerIds: string[];
  /** Whether the current viewing player has already voted in this stage. */
  hasVoted: boolean;
  /** Only set if Stage 1 completed and moved to Stage 2 (aggregate counts, never individual identities until RESULT). */
  stage1Summary?: {
    yesCount: number;
    noCount: number;
    majorityReached: boolean;
  };
}

export interface GameResult {
  outcome: GameOutcome;
  reason: string;
  secretWord: string;
  masterId: string;
  insiderId: string;
  guesserId: string | null;
  accusedPlayerId: string | null;
  questionElapsedSec: number;
  roles: Record<string, Role>;
  guesserVotes: Record<string, boolean>;
  suspectVotes: Record<string, string>;
  tieBrokenByGuesser: boolean;
}

/**
 * Per-player sanitized game state sent from server to a single client.
 * NEVER includes secretWord for Commoners, and NEVER includes hidden roles before RESULT.
 */
export interface ClientGameState {
  roomCode: string;
  phase: GamePhase;
  roundNumber: number;
  config: GameConfig;
  me: {
    id: string;
    name: string;
    isHost: boolean;
    role: Role | null;
    secretWord: string | null;
    /** Populated ONLY for the Master during active rounds so Master knows who the Insider is. Always null for Commoners and Insider. */
    knownInsiderName: string | null;
  };
  players: PublicPlayer[];
  timer: TimerState;
  questions: QuestionEntry[];
  messages: DiscussionMessage[];
  guesserId: string | null;
  customWordCount: number;
  /** Only populated for the Host while in LOBBY. Always empty for other players or active rounds. */
  customWords: string[];
  voting: PublicVotingState | null;
  result: GameResult | null;
}

export interface SocketAck<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface JoinRoomAckData {
  roomCode: string;
  playerId: string;
  playerToken: string;
}

export interface PublicRoomInfo {
  exists: boolean;
  roomCode: string;
  phase: GamePhase;
  playerCount: number;
  maxPlayers: number;
  joinable: boolean;
}
