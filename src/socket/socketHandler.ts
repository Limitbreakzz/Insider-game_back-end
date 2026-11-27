import type { Server, Socket } from 'socket.io';
import type {
  AnswerType,
  GameConfig,
  JoinRoomAckData,
  SocketAck,
} from '../types/game.js';
import type { ServerRoom } from '../engine/GameEngine.js';
import type { RoomService } from '../services/RoomService.js';

function replyOk<T>(ack: ((res: SocketAck<T>) => void) | undefined, data?: T): void {
  if (typeof ack === 'function') {
    ack({ ok: true, data });
  }
}

function replyErr<T>(ack: ((res: SocketAck<T>) => void) | undefined, err: unknown): void {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  if (typeof ack === 'function') {
    ack({ ok: false, error: message });
  }
}

export function registerSocketHandlers(io: Server, roomService: RoomService): void {
  /**
   * Emits a strictly per-player sanitized state to every connected player in the room.
   * Never broadcasts a shared room object containing hidden roles or the secret word.
   */
  const broadcastRoomState = (room: ServerRoom): void => {
    for (const player of room.players.values()) {
      if (player.isConnected && player.socketId) {
        const sanitized = roomService.getSanitizedStateForPlayer(room, player.id);
        io.to(player.socketId).emit('game:state', sanitized);
      }
    }
  };

  const syncWithBots = (room: ServerRoom): void => {
    broadcastRoomState(room);
    roomService.bots.onStateChange(room, roomService, broadcastRoomState);
  };

  io.on('connection', (socket: Socket) => {
    socket.on(
      'room:create',
      (
        payload: { playerName?: string; avatar?: string; config?: Partial<GameConfig>; fillBots?: boolean },
        ack?: (res: SocketAck<JoinRoomAckData>) => void
      ) => {
        try {
          const { room, player } = roomService.createRoom(
            String(payload?.playerName ?? ''),
            socket.id,
            payload?.config,
            payload?.avatar
          );
          if (payload?.fillBots) {
            while (room.players.size < room.config.minPlayers) {
              roomService.addBot(room.code, player.id);
            }
          }
          socket.join(room.code);
          replyOk(ack, {
            roomCode: room.code,
            playerId: player.id,
            playerToken: player.token,
          });
          broadcastRoomState(room);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'room:join',
      (
        payload: { roomCode?: string; playerName?: string; avatar?: string },
        ack?: (res: SocketAck<JoinRoomAckData>) => void
      ) => {
        try {
          const { room, player } = roomService.joinRoom(
            String(payload?.roomCode ?? ''),
            String(payload?.playerName ?? ''),
            socket.id,
            payload?.avatar
          );
          socket.join(room.code);
          replyOk(ack, {
            roomCode: room.code,
            playerId: player.id,
            playerToken: player.token,
          });
          broadcastRoomState(room);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on('bot:add', (ack?: (res: SocketAck) => void) => {
      try {
        const { room, player } = roomService.getBinding(socket.id);
        roomService.addBot(room.code, player.id);
        broadcastRoomState(room);
        replyOk(ack);
      } catch (err) {
        replyErr(ack, err);
      }
    });

    socket.on(
      'room:kick',
      (payload: { targetPlayerId?: string }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const { kickedSocketId } = roomService.kickPlayer(
            room.code,
            player.id,
            String(payload?.targetPlayerId ?? '')
          );
          if (kickedSocketId) {
            io.to(kickedSocketId).emit('room:kicked', { message: 'หัวหน้าห้องเชิญคุณออกจากห้อง' });
          }
          broadcastRoomState(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'room:reconnect',
      (
        payload: { roomCode?: string; playerToken?: string },
        ack?: (res: SocketAck<JoinRoomAckData>) => void
      ) => {
        try {
          const { room, player } = roomService.reconnectPlayer(
            String(payload?.roomCode ?? ''),
            String(payload?.playerToken ?? ''),
            socket.id
          );
          socket.join(room.code);
          replyOk(ack, {
            roomCode: room.code,
            playerId: player.id,
            playerToken: player.token,
          });
          broadcastRoomState(room);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on('room:leave', (ack?: (res: SocketAck) => void) => {
      try {
        const { room } = roomService.leaveRoom(socket.id);
        if (room) {
          socket.leave(room.code);
          broadcastRoomState(room);
        }
        replyOk(ack);
      } catch (err) {
        replyErr(ack, err);
      }
    });

    socket.on(
      'room:updateConfig',
      (payload: Partial<GameConfig>, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          roomService.updateConfig(room.code, player.id, payload ?? {});
          broadcastRoomState(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'room:updateCustomWords',
      (payload: { words?: string[] }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const list = Array.isArray(payload?.words) ? payload.words : [];
          roomService.updateCustomWords(room.code, player.id, list);
          broadcastRoomState(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on('game:start', (ack?: (res: SocketAck) => void) => {
      try {
        const { room, player } = roomService.getBinding(socket.id);
        roomService.bots.clearRoom(room.code);
        const transition = roomService.engine.startGame(room, player.id);
        roomService.applyPhaseTimer(room, transition, syncWithBots);
        syncWithBots(room);
        replyOk(ack);
      } catch (err) {
        replyErr(ack, err);
      }
    });

    socket.on(
      'game:ready',
      (payload: { ready?: boolean }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const transition = roomService.engine.setPlayerReady(
            room,
            player.id,
            Boolean(payload?.ready)
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'question:ask',
      (
        payload: { text?: string; kind?: 'QUESTION' | 'GUESS' },
        ack?: (res: SocketAck) => void
      ) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const kind = payload?.kind === 'GUESS' ? 'GUESS' : 'QUESTION';
          const { transition } = roomService.engine.askQuestion(
            room,
            player.id,
            String(payload?.text ?? ''),
            kind
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'question:answer',
      (
        payload: { questionId?: string; answer?: AnswerType },
        ack?: (res: SocketAck) => void
      ) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const transition = roomService.engine.answerQuestion(
            room,
            player.id,
            String(payload?.questionId ?? ''),
            payload?.answer as AnswerType
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'discussion:message',
      (payload: { text?: string }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          roomService.engine.sendDiscussionMessage(
            room,
            player.id,
            String(payload?.text ?? '')
          );
          broadcastRoomState(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'vote:guesser',
      (payload: { voteYes?: boolean }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          if (typeof payload?.voteYes !== 'boolean') {
            throw new Error('voteYes must be a boolean.');
          }
          const transition = roomService.engine.castGuesserVote(
            room,
            player.id,
            payload.voteYes
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on(
      'vote:suspect',
      (payload: { targetPlayerId?: string }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const transition = roomService.engine.castSuspectVote(
            room,
            player.id,
            String(payload?.targetPlayerId ?? '')
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on('game:advancePhase', (ack?: (res: SocketAck) => void) => {
      try {
        const { room, player } = roomService.getBinding(socket.id);
        const transition = roomService.engine.hostAdvancePhase(room, player.id);
        roomService.applyPhaseTimer(room, transition, syncWithBots);
        syncWithBots(room);
        replyOk(ack);
      } catch (err) {
        replyErr(ack, err);
      }
    });

    socket.on(
      'question:markGuesser',
      (payload: { guesserPlayerId?: string }, ack?: (res: SocketAck) => void) => {
        try {
          const { room, player } = roomService.getBinding(socket.id);
          const transition = roomService.engine.hostMarkGuesser(
            room,
            player.id,
            String(payload?.guesserPlayerId ?? '')
          );
          roomService.applyPhaseTimer(room, transition, syncWithBots);
          syncWithBots(room);
          replyOk(ack);
        } catch (err) {
          replyErr(ack, err);
        }
      }
    );

    socket.on('game:playAgain', (ack?: (res: SocketAck) => void) => {
      try {
        const { room, player } = roomService.getBinding(socket.id);
        roomService.bots.clearRoom(room.code);
        const transition = roomService.engine.resetToLobby(room, player.id);
        roomService.applyPhaseTimer(room, transition, broadcastRoomState);
        broadcastRoomState(room);
        replyOk(ack);
      } catch (err) {
        replyErr(ack, err);
      }
    });

    socket.on('disconnect', () => {
      const room = roomService.handleDisconnect(socket.id);
      if (room) {
        broadcastRoomState(room);
      }
    });
  });
}
