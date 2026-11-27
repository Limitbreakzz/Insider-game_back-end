import crypto from 'node:crypto';
import type {
  AnswerType,
  ClientGameState,
  DiscussionMessage,
  GameConfig,
  GamePhase,
  GameResult,
  PublicPlayer,
  PublicVotingState,
  QuestionEntry,
  Role,
  TimerState,
  VotingStage,
} from '../types/game.js';
import { pickRandomWord } from '../data/wordBank.js';

export interface ServerPlayer {
  id: string;
  name: string;
  avatar?: string;
  isBot: boolean;
  token: string;
  socketId: string | null;
  isHost: boolean;
  isConnected: boolean;
  isReady: boolean;
  role: Role | null;
}

export interface InternalVotingState {
  stage: VotingStage;
  eligibleVoterIds: string[];
  guesserVotes: Map<string, boolean>;
  suspectVotes: Map<string, string>;
  stage1Summary?: {
    yesCount: number;
    noCount: number;
    majorityReached: boolean;
  };
}

export interface ServerRoom {
  code: string;
  phase: GamePhase;
  roundNumber: number;
  config: GameConfig;
  players: Map<string, ServerPlayer>;
  secretWord: string | null;
  lastSecretWord: string | null;
  customWord: string;
  questionStartedAt: number | null;
  questionElapsedSec: number;
  questions: QuestionEntry[];
  messages: DiscussionMessage[];
  guesserId: string | null;
  voting: InternalVotingState | null;
  result: GameResult | null;
  createdAt: number;
}

export interface PhaseTransitionResult {
  changed: boolean;
  nextPhase?: GamePhase;
  timerDurationSec?: number;
  flippedFromElapsedSec?: number;
}

export function normalizeWord(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, '')
    .replace(/\s+/g, ' ');
}

function cryptoShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class GameEngine {
  /**
   * Assigns 1 Master, 1 Insider, and remaining Commoners using cryptographic randomness.
   * In MANUAL_HOST mode, the room Host is guaranteed to be Master so they can moderate the table.
   */
  assignRoles(room: ServerRoom): void {
    const playerList = Array.from(room.players.values());
    if (playerList.length < room.config.minPlayers) {
      throw new Error(`ต้องมีผู้เล่นอย่างน้อย ${room.config.minPlayers} คนจึงจะเริ่มเกมได้`);
    }

    if (room.config.controlMode === 'MANUAL_HOST') {
      const host = playerList.find((p) => p.isHost) ?? playerList[0];
      const others = cryptoShuffle(playerList.filter((p) => p.id !== host.id));
      host.role = 'MASTER';
      host.isReady = false;
      others.forEach((player, index) => {
        player.role = index === 0 ? 'INSIDER' : 'COMMONER';
        player.isReady = false;
      });
      return;
    }

    const shuffled = cryptoShuffle(playerList);
    shuffled.forEach((player, index) => {
      if (index === 0) {
        player.role = 'MASTER';
      } else if (index === 1) {
        player.role = 'INSIDER';
      } else {
        player.role = 'COMMONER';
      }
      player.isReady = false;
    });
  }

  startGame(room: ServerRoom, requesterId: string): PhaseTransitionResult {
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('Only the room host can start the game.');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('Game has already started.');
    }
    if (room.players.size < room.config.minPlayers) {
      throw new Error(`ต้องมีผู้เล่นอย่างน้อย ${room.config.minPlayers} คนจึงจะเริ่มเกมได้`);
    }
    const unreadyGuests = Array.from(room.players.values()).filter(
      (p) => !p.isHost && !p.isReady
    );
    if (unreadyGuests.length > 0) {
      throw new Error(`รอผู้เล่นทุกคนกดพร้อมก่อนเริ่มเกม (ยังไม่พร้อม ${unreadyGuests.length} คน)`);
    }

    room.roundNumber += 1;
    room.questions = [];
    room.messages = [];
    room.guesserId = null;
    room.voting = null;
    room.result = null;
    room.questionStartedAt = null;
    room.questionElapsedSec = 0;

    this.assignRoles(room);
    const fixedWord = room.customWord.trim();
    room.secretWord = fixedWord
      ? fixedWord
      : pickRandomWord(room.config.wordCategory, room.lastSecretWord);
    room.lastSecretWord = room.secretWord;
    room.phase = 'ROLE_REVEAL';

    return {
      changed: true,
      nextPhase: 'ROLE_REVEAL',
      timerDurationSec: room.config.roleRevealDurationSec,
    };
  }

  setPlayerReady(room: ServerRoom, playerId: string, ready: boolean): PhaseTransitionResult {
    const player = room.players.get(playerId);
    if (!player) {
      throw new Error('Player not found in room.');
    }

    if (room.phase === 'LOBBY') {
      player.isReady = ready;
      return { changed: true };
    }

    if (room.phase === 'ROLE_REVEAL') {
      player.isReady = ready;
      const connectedPlayers = Array.from(room.players.values()).filter((p) => p.isConnected);
      if (connectedPlayers.length > 0 && connectedPlayers.every((p) => p.isReady)) {
        return this.enterQuestionPhase(room);
      }
      return { changed: true };
    }

    if (room.phase === 'DISCUSSION') {
      player.isReady = ready;
      const connectedPlayers = Array.from(room.players.values()).filter((p) => p.isConnected);
      if (connectedPlayers.length > 0 && connectedPlayers.every((p) => p.isReady)) {
        return this.enterVotingPhase(room);
      }
      return { changed: true };
    }

    throw new Error('Cannot change ready state in the current phase.');
  }

  enterQuestionPhase(room: ServerRoom): PhaseTransitionResult {
    if (room.phase !== 'ROLE_REVEAL') {
      return { changed: false };
    }

    for (const p of room.players.values()) {
      p.isReady = false;
    }

    room.phase = 'QUESTION';
    room.questionStartedAt = Date.now();
    room.questionElapsedSec = 0;

    return {
      changed: true,
      nextPhase: 'QUESTION',
      timerDurationSec: room.config.questionDurationSec,
    };
  }

  askQuestion(
    room: ServerRoom,
    playerId: string,
    text: string,
    kind: 'QUESTION' | 'GUESS'
  ): { entry: QuestionEntry; transition: PhaseTransitionResult } {
    if (room.phase !== 'QUESTION') {
      throw new Error('Questions and guesses are only allowed during the Question phase.');
    }

    const player = room.players.get(playerId);
    if (!player) {
      throw new Error('Player not found.');
    }
    if (player.role === 'MASTER') {
      throw new Error('The Master cannot ask questions or submit guesses.');
    }

    const cleaned = text.trim();
    if (!cleaned || cleaned.length > 200) {
      throw new Error('Input must be between 1 and 200 characters.');
    }

    const entry: QuestionEntry = {
      id: crypto.randomUUID(),
      playerId: player.id,
      playerName: player.name,
      text: cleaned,
      kind,
      answer: null,
      askedAt: Date.now(),
      answeredAt: null,
    };

    room.questions.push(entry);

    // Server-authoritative exact match check when a player submits a direct GUESS
    if (
      kind === 'GUESS' &&
      room.secretWord &&
      normalizeWord(cleaned) === normalizeWord(room.secretWord)
    ) {
      entry.answer = 'CORRECT';
      entry.answeredAt = Date.now();
      const transition = this.handleWordDiscovered(room, player.id);
      return { entry, transition };
    }

    return { entry, transition: { changed: true } };
  }

  answerQuestion(
    room: ServerRoom,
    masterId: string,
    questionId: string,
    answer: AnswerType
  ): PhaseTransitionResult {
    if (room.phase !== 'QUESTION') {
      throw new Error('Answers can only be given during the Question phase.');
    }

    const master = room.players.get(masterId);
    if (!master || master.role !== 'MASTER') {
      throw new Error('Only the Master can answer questions.');
    }

    if (!['YES', 'NO', 'MAYBE', 'UNKNOWN', 'CORRECT'].includes(answer)) {
      throw new Error('Invalid answer type.');
    }

    const entry = room.questions.find((q) => q.id === questionId);
    if (!entry) {
      throw new Error('Question not found.');
    }
    if (entry.answer !== null) {
      throw new Error('This question has already been answered.');
    }

    entry.answer = answer;
    entry.answeredAt = Date.now();

    if (answer === 'CORRECT') {
      return this.handleWordDiscovered(room, entry.playerId);
    }

    return { changed: true };
  }

  /**
   * In MANUAL_HOST mode, lets the Host/Master advance ROLE_REVEAL -> QUESTION or DISCUSSION -> VOTING.
   */
  hostAdvancePhase(room: ServerRoom, requesterId: string): PhaseTransitionResult {
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่ข้ามเฟสได้');
    }
    if (room.config.controlMode !== 'MANUAL_HOST') {
      throw new Error('ใช้ได้เฉพาะในโหมดหัวหน้าห้องคุมเกมเท่านั้น');
    }
    if (room.phase === 'ROLE_REVEAL') {
      return this.enterQuestionPhase(room);
    }
    if (room.phase === 'DISCUSSION') {
      return this.enterVotingPhase(room);
    }
    throw new Error('ไม่สามารถข้ามเฟสปัจจุบันได้');
  }

  /**
   * In MANUAL_HOST mode, lets the Host/Master select who shouted the correct word in person.
   */
  hostMarkGuesser(room: ServerRoom, requesterId: string, guesserPlayerId: string): PhaseTransitionResult {
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost || requester.role !== 'MASTER') {
      throw new Error('เฉพาะหัวหน้าห้องที่เป็นมาสเตอร์เท่านั้นที่ระบุคนทายถูกได้');
    }
    if (room.config.controlMode !== 'MANUAL_HOST') {
      throw new Error('ใช้ได้เฉพาะในโหมดหัวหน้าห้องคุมเกมเท่านั้น');
    }
    if (room.phase !== 'QUESTION') {
      throw new Error('สามารถระบุคนทายถูกได้เฉพาะในเฟสถาม-ตอบเท่านั้น');
    }
    const guesser = room.players.get(guesserPlayerId);
    if (!guesser || guesser.role === 'MASTER') {
      throw new Error('กรุณาเลือกผู้เล่นที่ไม่ใช่มาสเตอร์');
    }
    return this.handleWordDiscovered(room, guesser.id);
  }

  handleWordDiscovered(room: ServerRoom, guesserId: string): PhaseTransitionResult {
    if (room.phase !== 'QUESTION') {
      return { changed: false };
    }

    const elapsedMs = room.questionStartedAt ? Date.now() - room.questionStartedAt : 0;
    const elapsedSec = Math.max(
      1,
      Math.min(room.config.questionDurationSec, Math.ceil(elapsedMs / 1000))
    );

    room.questionElapsedSec = elapsedSec;
    room.guesserId = guesserId;
    room.phase = 'DISCUSSION';

    for (const p of room.players.values()) {
      p.isReady = false;
    }

    // Faithful Oink Games flipped sand timer: discussion time equals elapsed question time
    // (clamped to minDiscussionSec so fast rounds remain playable, or fixed if configured).
    const discussionDurationSec =
      room.config.discussionMode === 'FLIPPED_TIMER'
        ? Math.max(room.config.minDiscussionSec, elapsedSec)
        : room.config.fixedDiscussionSec;

    return {
      changed: true,
      nextPhase: 'DISCUSSION',
      timerDurationSec: discussionDurationSec,
      flippedFromElapsedSec:
        room.config.discussionMode === 'FLIPPED_TIMER' ? elapsedSec : undefined,
    };
  }

  handleQuestionTimeout(room: ServerRoom): PhaseTransitionResult {
    if (room.phase !== 'QUESTION') {
      return { changed: false };
    }

    room.questionElapsedSec = room.config.questionDurationSec;
    room.phase = 'RESULT';

    const master = this.findPlayerByRole(room, 'MASTER');
    const insider = this.findPlayerByRole(room, 'INSIDER');

    room.result = {
      outcome: 'ALL_LOSE',
      reason: 'หมดเวลาก่อนจะทายคำลับได้ ทุกคนแพ้ในรอบนี้!',
      secretWord: room.secretWord ?? '',
      masterId: master?.id ?? '',
      insiderId: insider?.id ?? '',
      guesserId: null,
      accusedPlayerId: null,
      questionElapsedSec: room.questionElapsedSec,
      roles: this.collectRoles(room),
      guesserVotes: {},
      suspectVotes: {},
      tieBrokenByGuesser: false,
    };

    return { changed: true, nextPhase: 'RESULT' };
  }

  sendDiscussionMessage(room: ServerRoom, playerId: string, text: string): DiscussionMessage {
    if (room.phase !== 'DISCUSSION' && room.phase !== 'VOTING') {
      throw new Error('Discussion chat is only available during Discussion and Voting.');
    }

    const player = room.players.get(playerId);
    if (!player) {
      throw new Error('Player not found.');
    }

    const cleaned = text.trim();
    if (!cleaned || cleaned.length > 300) {
      throw new Error('Message must be between 1 and 300 characters.');
    }

    const message: DiscussionMessage = {
      id: crypto.randomUUID(),
      playerId: player.id,
      playerName: player.name,
      text: cleaned,
      sentAt: Date.now(),
    };
    room.messages.push(message);
    return message;
  }

  enterVotingPhase(room: ServerRoom): PhaseTransitionResult {
    if (room.phase !== 'DISCUSSION') {
      return { changed: false };
    }

    for (const p of room.players.values()) {
      p.isReady = false;
    }

    const eligibleVoterIds = Array.from(room.players.values())
      .filter((p) => room.config.masterCanVote || p.role !== 'MASTER')
      .map((p) => p.id);

    const initialStage: VotingStage =
      room.config.votingMode === 'TWO_STAGE' && room.guesserId ? 'GUESSER_VOTE' : 'SUSPECT_VOTE';

    room.phase = 'VOTING';
    room.voting = {
      stage: initialStage,
      eligibleVoterIds,
      guesserVotes: new Map(),
      suspectVotes: new Map(),
    };

    return {
      changed: true,
      nextPhase: 'VOTING',
      timerDurationSec: room.config.votingDurationSec,
    };
  }

  castGuesserVote(room: ServerRoom, voterId: string, voteYes: boolean): PhaseTransitionResult {
    if (room.phase !== 'VOTING' || !room.voting) {
      throw new Error('Voting is not currently active.');
    }
    if (room.voting.stage !== 'GUESSER_VOTE') {
      throw new Error('Not currently in the Guesser accusation vote stage.');
    }
    if (!room.voting.eligibleVoterIds.includes(voterId)) {
      throw new Error('You are not eligible to vote in this round.');
    }
    if (room.voting.guesserVotes.has(voterId)) {
      throw new Error('You have already cast your vote.');
    }

    room.voting.guesserVotes.set(voterId, Boolean(voteYes));

    if (this.allEligibleVoted(room, room.voting.guesserVotes)) {
      return this.resolveGuesserVote(room);
    }

    return { changed: true };
  }

  castSuspectVote(room: ServerRoom, voterId: string, targetPlayerId: string): PhaseTransitionResult {
    if (room.phase !== 'VOTING' || !room.voting) {
      throw new Error('Voting is not currently active.');
    }
    if (room.voting.stage !== 'SUSPECT_VOTE') {
      throw new Error('Not currently in the suspect selection vote stage.');
    }
    if (!room.voting.eligibleVoterIds.includes(voterId)) {
      throw new Error('You are not eligible to vote in this round.');
    }
    if (room.voting.suspectVotes.has(voterId)) {
      throw new Error('You have already cast your vote.');
    }

    const target = room.players.get(targetPlayerId);
    if (!target) {
      throw new Error('Selected player does not exist.');
    }
    if (target.role === 'MASTER') {
      throw new Error('The Master cannot be voted as the Insider.');
    }
    if (target.id === voterId) {
      throw new Error('You cannot vote for yourself.');
    }

    room.voting.suspectVotes.set(voterId, targetPlayerId);

    if (this.allEligibleVoted(room, room.voting.suspectVotes)) {
      return this.resolveSuspectVote(room);
    }

    return { changed: true };
  }

  handleVotingTimeout(room: ServerRoom): PhaseTransitionResult {
    if (room.phase !== 'VOTING' || !room.voting) {
      return { changed: false };
    }
    if (room.voting.stage === 'GUESSER_VOTE') {
      return this.resolveGuesserVote(room);
    }
    return this.resolveSuspectVote(room);
  }

  private allEligibleVoted(room: ServerRoom, votes: Map<string, unknown>): boolean {
    if (!room.voting) return false;
    const activeEligible = room.voting.eligibleVoterIds.filter((id) => {
      const p = room.players.get(id);
      return p && p.isConnected;
    });
    const required = activeEligible.length > 0 ? activeEligible : room.voting.eligibleVoterIds;
    return required.every((id) => votes.has(id));
  }

  private resolveGuesserVote(room: ServerRoom): PhaseTransitionResult {
    if (!room.voting) return { changed: false };

    let yesCount = 0;
    let noCount = 0;
    for (const val of room.voting.guesserVotes.values()) {
      if (val) yesCount += 1;
      else noCount += 1;
    }

    const totalCast = yesCount + noCount;
    const majorityReached = totalCast > 0 && yesCount > totalCast / 2;

    room.voting.stage1Summary = {
      yesCount,
      noCount,
      majorityReached,
    };

    if (majorityReached && room.guesserId) {
      return this.finalizeResult(room, room.guesserId, false, 'guesser_majority');
    }

    // No strict majority YES -> proceed to Stage 2 (point and accuse)
    room.voting.stage = 'SUSPECT_VOTE';
    return {
      changed: true,
      nextPhase: 'VOTING',
      timerDurationSec: room.config.votingDurationSec,
    };
  }

  private resolveSuspectVote(room: ServerRoom): PhaseTransitionResult {
    if (!room.voting) return { changed: false };

    const tally = new Map<string, number>();
    for (const targetId of room.voting.suspectVotes.values()) {
      tally.set(targetId, (tally.get(targetId) ?? 0) + 1);
    }

    let maxVotes = 0;
    for (const count of tally.values()) {
      if (count > maxVotes) maxVotes = count;
    }

    if (maxVotes === 0) {
      return this.finalizeResult(room, null, false, 'no_votes');
    }

    const topCandidates = Array.from(tally.entries())
      .filter(([, count]) => count === maxVotes)
      .map(([id]) => id);

    if (topCandidates.length === 1) {
      return this.finalizeResult(room, topCandidates[0], false, 'suspect_plurality');
    }

    // Official Oink Games tie-breaker: the person who guessed the word breaks the tie
    if (room.guesserId) {
      const guesserPick = room.voting.suspectVotes.get(room.guesserId);
      if (guesserPick && topCandidates.includes(guesserPick)) {
        return this.finalizeResult(room, guesserPick, true, 'tie_broken');
      }
    }

    // Unresolved tie -> Insider escapes and wins
    return this.finalizeResult(room, null, false, 'unresolved_tie');
  }

  private finalizeResult(
    room: ServerRoom,
    accusedPlayerId: string | null,
    tieBrokenByGuesser: boolean,
    resolutionKind: 'guesser_majority' | 'suspect_plurality' | 'tie_broken' | 'unresolved_tie' | 'no_votes'
  ): PhaseTransitionResult {
    const master = this.findPlayerByRole(room, 'MASTER');
    const insider = this.findPlayerByRole(room, 'INSIDER');
    const accused = accusedPlayerId ? room.players.get(accusedPlayerId) : null;

    const caughtInsider = Boolean(accusedPlayerId && insider && accusedPlayerId === insider.id);
    const outcome = caughtInsider ? 'COMMONERS_WIN' : 'INSIDER_WIN';

    let reason = '';
    if (caughtInsider) {
      if (resolutionKind === 'guesser_majority') {
        reason = `เสียงส่วนใหญ่โหวตยืนยันและจับตัว ${accused?.name ?? 'อินไซเดอร์'} ได้สำเร็จ! ชาวบ้านและมาสเตอร์ชนะ!`;
      } else if (tieBrokenByGuesser) {
        reason = `คะแนนเสมอกัน แต่คนทายคำลับตัดสินชี้ขาดและจับตัว ${accused?.name ?? 'อินไซเดอร์'} ได้! ชาวบ้านและมาสเตอร์ชนะ!`;
      } else {
        reason = `ทุกคนร่วมกันจับตัว ${accused?.name ?? 'อินไซเดอร์'} ได้สำเร็จ! ชาวบ้านและมาสเตอร์ชนะ!`;
      }
    } else if (resolutionKind === 'unresolved_tie') {
      reason = 'ผลโหวตเสมอกันโดยไม่มีผู้ชี้ขาด อินไซเดอร์หลบหนีไปได้และชนะคนเดียว!';
    } else if (resolutionKind === 'no_votes') {
      reason = 'ไม่มีผู้ลงคะแนนภายในเวลาที่กำหนด อินไซเดอร์ชนะคนเดียว!';
    } else if (resolutionKind === 'guesser_majority') {
      reason = `เสียงส่วนใหญ่เข้าใจผิดและโหวตกล่าวหา ${accused?.name ?? 'ผู้บริสุทธิ์'} อินไซเดอร์จึงชนะคนเดียว!`;
    } else {
      reason = `กลุ่มเลือกกล่าวหา ${accused?.name ?? 'ชาวบ้านผู้บริสุทธิ์'} ทำให้อินไซเดอร์รอดไปได้และชนะคนเดียว!`;
    }

    room.phase = 'RESULT';
    room.result = {
      outcome,
      reason,
      secretWord: room.secretWord ?? '',
      masterId: master?.id ?? '',
      insiderId: insider?.id ?? '',
      guesserId: room.guesserId,
      accusedPlayerId,
      questionElapsedSec: room.questionElapsedSec,
      roles: this.collectRoles(room),
      guesserVotes: room.voting ? Object.fromEntries(room.voting.guesserVotes) : {},
      suspectVotes: room.voting ? Object.fromEntries(room.voting.suspectVotes) : {},
      tieBrokenByGuesser,
    };

    return { changed: true, nextPhase: 'RESULT' };
  }

  resetToLobby(room: ServerRoom, requesterId: string): PhaseTransitionResult {
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('Only the room host can start a new game.');
    }
    if (room.phase !== 'RESULT') {
      throw new Error('Can only return to lobby after the round finishes.');
    }

    room.phase = 'LOBBY';
    room.secretWord = null;
    room.customWord = '';
    room.questionStartedAt = null;
    room.questionElapsedSec = 0;
    room.questions = [];
    room.messages = [];
    room.guesserId = null;
    room.voting = null;
    room.result = null;

    for (const p of room.players.values()) {
      p.role = null;
      p.isReady = false;
    }

    return { changed: true, nextPhase: 'LOBBY' };
  }

  /**
   * CRITICAL SECURITY BOUNDARY:
   * Builds a strictly sanitized, per-player projection of the room state.
   * - Commoners NEVER receive secretWord before RESULT.
   * - Hidden roles (Insider/Commoner) are NEVER included in players[] before RESULT.
   * - Individual votes are NEVER exposed before RESULT.
   */
  projectStateForPlayer(
    room: ServerRoom,
    viewerId: string,
    timerState: TimerState
  ): ClientGameState {
    const viewer = room.players.get(viewerId);
    if (!viewer) {
      throw new Error('Viewer is not in this room.');
    }

    const isResult = room.phase === 'RESULT';
    const isLobby = room.phase === 'LOBBY';

    const canSeeSecretWord =
      isResult || viewer.role === 'MASTER' || viewer.role === 'INSIDER';
    const insiderPlayer = !isLobby ? this.findPlayerByRole(room, 'INSIDER') : undefined;
    const knownInsiderName =
      !isLobby && viewer.role === 'MASTER' ? (insiderPlayer?.name ?? null) : null;

    const players: PublicPlayer[] = Array.from(room.players.values()).map((p) => {
      const publicPlayer: PublicPlayer = {
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        isHost: p.isHost,
        isConnected: p.isConnected,
        isReady: p.isReady,
        isMaster: !isLobby && p.role === 'MASTER',
      };
      if (isResult && p.role) {
        publicPlayer.role = p.role;
      }
      return publicPlayer;
    });

    let voting: PublicVotingState | null = null;
    if (room.phase === 'VOTING' && room.voting) {
      const activeVotes =
        room.voting.stage === 'GUESSER_VOTE'
          ? room.voting.guesserVotes
          : room.voting.suspectVotes;

      voting = {
        stage: room.voting.stage,
        guesserId: room.guesserId,
        eligibleVoterIds: [...room.voting.eligibleVoterIds],
        votedPlayerIds: Array.from(activeVotes.keys()),
        hasVoted: activeVotes.has(viewer.id),
        stage1Summary: room.voting.stage1Summary,
      };
    }

    return {
      roomCode: room.code,
      phase: room.phase,
      roundNumber: room.roundNumber,
      config: { ...room.config },
      me: {
        id: viewer.id,
        name: viewer.name,
        isHost: viewer.isHost,
        role: isLobby ? null : viewer.role,
        secretWord: canSeeSecretWord ? room.secretWord : null,
        knownInsiderName,
      },
      players,
      timer: timerState,
      questions: room.questions.map((q) => ({ ...q })),
      messages: room.messages.map((m) => ({ ...m })),
      guesserId: room.guesserId,
      hasCustomWord: room.customWord.trim().length > 0,
      customWord: isLobby && viewer.isHost ? room.customWord : '',
      voting,
      result: isResult && room.result ? { ...room.result } : null,
    };
  }

  private findPlayerByRole(room: ServerRoom, role: Role): ServerPlayer | undefined {
    return Array.from(room.players.values()).find((p) => p.role === role);
  }

  private collectRoles(room: ServerRoom): Record<string, Role> {
    const map: Record<string, Role> = {};
    for (const p of room.players.values()) {
      if (p.role) {
        map[p.id] = p.role;
      }
    }
    return map;
  }
}
