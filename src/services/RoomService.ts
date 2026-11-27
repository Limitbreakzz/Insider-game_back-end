import crypto from 'node:crypto';
import type {
  ClientGameState,
  GameConfig,
  PublicRoomInfo,
} from '../types/game.js';
import { DEFAULT_GAME_CONFIG, sanitizeConfigUpdate } from '../config/gameDefaults.js';
import {
  GameEngine,
  type PhaseTransitionResult,
  type ServerPlayer,
  type ServerRoom,
} from '../engine/GameEngine.js';
import { BotManager, pickBotIdentity } from '../engine/BotManager.js';
import { TimerManager } from '../engine/TimerManager.js';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeAvatar(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('preset:') && trimmed.length <= 24) return trimmed;
  if (trimmed.startsWith('data:image/') && trimmed.length <= 45_000) return trimmed;
  return undefined;
}

export class RoomService {
  private rooms = new Map<string, ServerRoom>();
  private socketIndex = new Map<string, { roomCode: string; playerId: string }>();
  public readonly engine = new GameEngine();
  public readonly timers = new TimerManager();
  public readonly bots = new BotManager();

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_CHARS[crypto.randomInt(0, ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('Unable to allocate a unique room code.');
  }

  private sanitizeName(name: string): string {
    const cleaned = name.trim().replace(/\s+/g, ' ');
    if (cleaned.length < 1 || cleaned.length > 24) {
      throw new Error('Player name must be between 1 and 24 characters.');
    }
    return cleaned;
  }

  createRoom(
    playerName: string,
    socketId: string,
    initialConfig?: Partial<GameConfig>,
    avatar?: string
  ): { room: ServerRoom; player: ServerPlayer } {
    const name = this.sanitizeName(playerName);
    const code = this.generateRoomCode();
    const playerId = crypto.randomUUID();
    const token = crypto.randomBytes(24).toString('hex');

    const host: ServerPlayer = {
      id: playerId,
      name,
      avatar: sanitizeAvatar(avatar),
      isBot: false,
      token,
      socketId,
      isHost: true,
      isConnected: true,
      isReady: false,
      role: null,
    };

    const config = initialConfig
      ? sanitizeConfigUpdate(DEFAULT_GAME_CONFIG, initialConfig)
      : { ...DEFAULT_GAME_CONFIG };

    const room: ServerRoom = {
      code,
      phase: 'LOBBY',
      roundNumber: 0,
      config,
      players: new Map([[playerId, host]]),
      secretWord: null,
      lastSecretWord: null,
      customWords: [],
      questionStartedAt: null,
      questionElapsedSec: 0,
      questions: [],
      messages: [],
      guesserId: null,
      voting: null,
      result: null,
      createdAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.socketIndex.set(socketId, { roomCode: code, playerId });
    return { room, player: host };
  }

  joinRoom(
    rawCode: string,
    playerName: string,
    socketId: string,
    avatar?: string
  ): { room: ServerRoom; player: ServerPlayer } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      throw new Error('ไม่พบห้องนี้ กรุณาตรวจสอบรหัสห้องอีกครั้ง');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('ไม่สามารถเข้าห้องได้ เนื่องจากเกมเริ่มไปแล้ว');
    }
    if (room.players.size >= room.config.maxPlayers) {
      throw new Error('ห้องนี้เต็มแล้ว');
    }

    const name = this.sanitizeName(playerName);
    const nameTaken = Array.from(room.players.values()).some(
      (p) => p.name.toLowerCase() === name.toLowerCase()
    );
    if (nameTaken) {
      throw new Error('มีผู้เล่นใช้ชื่อนี้ในห้องแล้ว กรุณาใช้ชื่ออื่น');
    }

    const playerId = crypto.randomUUID();
    const token = crypto.randomBytes(24).toString('hex');

    const player: ServerPlayer = {
      id: playerId,
      name,
      avatar: sanitizeAvatar(avatar),
      isBot: false,
      token,
      socketId,
      isHost: false,
      isConnected: true,
      isReady: false,
      role: null,
    };

    room.players.set(playerId, player);
    this.socketIndex.set(socketId, { roomCode: code, playerId });
    return { room, player };
  }

  addBot(roomCode: string, requesterId: string): ServerRoom {
    const room = this.getRoomOrThrow(roomCode);
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เพิ่มบอทได้');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('เพิ่มบอทได้เฉพาะในห้องล็อบบี้เท่านั้น');
    }
    if (room.players.size >= room.config.maxPlayers) {
      throw new Error('ห้องเต็มแล้ว');
    }

    const existingNames = new Set(Array.from(room.players.values()).map((p) => p.name.toLowerCase()));
    const identity = pickBotIdentity(existingNames);
    const botId = `bot-${crypto.randomUUID()}`;

    room.players.set(botId, {
      id: botId,
      name: identity.name,
      avatar: identity.avatar,
      isBot: true,
      token: '',
      socketId: null,
      isHost: false,
      isConnected: true,
      isReady: true,
      role: null,
    });
    return room;
  }

  kickPlayer(roomCode: string, requesterId: string, targetPlayerId: string): { room: ServerRoom; kickedSocketId: string | null } {
    const room = this.getRoomOrThrow(roomCode);
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่ลบผู้เล่นได้');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('ลบผู้เล่นได้เฉพาะในห้องล็อบบี้เท่านั้น');
    }
    if (targetPlayerId === requesterId) {
      throw new Error('ไม่สามารถเตะตัวเองได้');
    }

    const target = room.players.get(targetPlayerId);
    if (!target) {
      throw new Error('ไม่พบผู้เล่นที่เลือก');
    }

    const kickedSocketId = target.socketId;
    if (kickedSocketId) {
      this.socketIndex.delete(kickedSocketId);
    }
    room.players.delete(targetPlayerId);
    return { room, kickedSocketId };
  }

  reconnectPlayer(
    rawCode: string,
    playerToken: string,
    socketId: string
  ): { room: ServerRoom; player: ServerPlayer } {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      throw new Error('Room no longer exists.');
    }

    const player = Array.from(room.players.values()).find((p) => p.token === playerToken);
    if (!player) {
      throw new Error('Invalid session token for this room.');
    }

    if (player.socketId && player.socketId !== socketId) {
      this.socketIndex.delete(player.socketId);
    }

    player.socketId = socketId;
    player.isConnected = true;
    this.socketIndex.set(socketId, { roomCode: code, playerId: player.id });
    return { room, player };
  }

  leaveRoom(socketId: string): { room: ServerRoom | null; deleted: boolean } {
    const binding = this.socketIndex.get(socketId);
    if (!binding) return { room: null, deleted: false };

    this.socketIndex.delete(socketId);
    const room = this.rooms.get(binding.roomCode);
    if (!room) return { room: null, deleted: false };

    const player = room.players.get(binding.playerId);
    if (!player) return { room, deleted: false };

    if (room.phase === 'LOBBY') {
      room.players.delete(player.id);
      if (room.players.size === 0) {
        this.timers.clear(room.code);
        this.rooms.delete(room.code);
        return { room: null, deleted: true };
      }
      if (player.isHost) {
        this.reassignHost(room);
      }
      return { room, deleted: false };
    }

    // Mid-game leave marks player disconnected rather than corrupting active roles
    player.isConnected = false;
    player.socketId = null;
    if (player.isHost) {
      this.reassignHost(room);
    }
    return { room, deleted: false };
  }

  handleDisconnect(socketId: string): ServerRoom | null {
    const binding = this.socketIndex.get(socketId);
    if (!binding) return null;

    this.socketIndex.delete(socketId);
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;

    const player = room.players.get(binding.playerId);
    if (!player) return null;

    if (player.socketId === socketId) {
      player.isConnected = false;
      player.socketId = null;
    }

    return room;
  }

  updateConfig(
    roomCode: string,
    requesterId: string,
    patch: Partial<GameConfig>
  ): ServerRoom {
    const room = this.getRoomOrThrow(roomCode);
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('Only the host can update room settings.');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('Room settings can only be changed in the lobby.');
    }

    room.config = sanitizeConfigUpdate(room.config, patch);
    return room;
  }

  updateCustomWords(roomCode: string, requesterId: string, rawWords: string[]): ServerRoom {
    const room = this.getRoomOrThrow(roomCode);
    const requester = room.players.get(requesterId);
    if (!requester || !requester.isHost) {
      throw new Error('เฉพาะหัวหน้าห้องเท่านั้นที่เพิ่มคำลับเองได้');
    }
    if (room.phase !== 'LOBBY') {
      throw new Error('เพิ่มคำลับเองได้เฉพาะในห้องล็อบบี้เท่านั้น');
    }

    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const item of rawWords) {
      const word = String(item ?? '').trim().replace(/\s+/g, ' ');
      if (!word || word.length > 40) continue;
      const key = word.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(word);
      if (cleaned.length >= 50) break;
    }

    room.customWords = cleaned;
    if (cleaned.length > 0 && room.config.wordCategory !== 'CUSTOM') {
      room.config.wordCategory = 'CUSTOM';
    } else if (cleaned.length === 0 && room.config.wordCategory === 'CUSTOM') {
      room.config.wordCategory = 'ALL';
    }
    return room;
  }

  getBinding(socketId: string): { room: ServerRoom; player: ServerPlayer } {
    const binding = this.socketIndex.get(socketId);
    if (!binding) {
      throw new Error('You are not currently in a room.');
    }
    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      throw new Error('Room not found.');
    }
    const player = room.players.get(binding.playerId);
    if (!player) {
      throw new Error('Player session not found.');
    }
    return { room, player };
  }

  getRoom(code: string): ServerRoom | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  getRoomOrThrow(code: string): ServerRoom {
    const room = this.getRoom(code);
    if (!room) {
      throw new Error('Room not found.');
    }
    return room;
  }

  getPublicRoomInfo(code: string): PublicRoomInfo | null {
    const room = this.getRoom(code);
    if (!room) return null;
    return {
      exists: true,
      roomCode: room.code,
      phase: room.phase,
      playerCount: room.players.size,
      maxPlayers: room.config.maxPlayers,
      joinable: room.phase === 'LOBBY' && room.players.size < room.config.maxPlayers,
    };
  }

  getSanitizedStateForPlayer(room: ServerRoom, playerId: string): ClientGameState {
    const timerState = this.timers.getState(room.code, room.phase);
    return this.engine.projectStateForPlayer(room, playerId, timerState);
  }

  applyPhaseTimer(
    room: ServerRoom,
    transition: PhaseTransitionResult,
    onBroadcast: (r: ServerRoom) => void
  ): void {
    if (!transition.nextPhase) return;

    if (transition.nextPhase === 'LOBBY' || transition.nextPhase === 'RESULT') {
      this.timers.clear(room.code);
      return;
    }

    if (!transition.timerDurationSec) return;

    const expectedPhase = transition.nextPhase;
    this.timers.start(
      room.code,
      expectedPhase,
      transition.timerDurationSec,
      () => {
        // Periodic timer sync broadcast
        if (this.rooms.has(room.code) && room.phase === expectedPhase) {
          onBroadcast(room);
        }
      },
      () => {
        if (!this.rooms.has(room.code) || room.phase !== expectedPhase) return;

        let nextTransition: PhaseTransitionResult = { changed: false };
        if (expectedPhase === 'ROLE_REVEAL') {
          nextTransition = this.engine.enterQuestionPhase(room);
        } else if (expectedPhase === 'QUESTION') {
          nextTransition = this.engine.handleQuestionTimeout(room);
        } else if (expectedPhase === 'DISCUSSION') {
          nextTransition = this.engine.enterVotingPhase(room);
        } else if (expectedPhase === 'VOTING') {
          nextTransition = this.engine.handleVotingTimeout(room);
        }

        if (nextTransition.changed) {
          this.applyPhaseTimer(room, nextTransition, onBroadcast);
          onBroadcast(room);
        }
      },
      transition.flippedFromElapsedSec
    );
  }

  private reassignHost(room: ServerRoom): void {
    const connected = Array.from(room.players.values()).find((p) => p.isConnected);
    const fallback = connected ?? Array.from(room.players.values())[0];
    if (fallback) {
      for (const p of room.players.values()) {
        p.isHost = p.id === fallback.id;
      }
    }
  }
}
