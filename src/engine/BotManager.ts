import crypto from 'node:crypto';
import type { AnswerType, GamePhase } from '../types/game.js';
import type { ServerRoom } from './GameEngine.js';
import type { RoomService } from '../services/RoomService.js';

export const BOT_NAMES = [
  'น้องมะลิ',
  'พี่ต้น',
  'น้องบีม',
  'คุณแพท',
  'เจ้าปิง',
  'น้องออม',
  'พี่มาร์ค',
  'น้องฟ้า',
];

const BOT_AVATARS = ['crimson', 'amber', 'teal', 'indigo', 'rose', 'emerald', 'violet', 'slate'];

const BOT_QUESTIONS = [
  'เป็นสิ่งมีชีวิตไหม?',
  'กินได้ไหม?',
  'พบได้ในบ้านไหม?',
  'ใหญ่กว่าคนไหม?',
  'จับต้องได้ไหม?',
  'ใช้ในชีวิตประจำวันไหม?',
  'ทำจากธรรมชาติไหม?',
  'ต้องใช้ไฟฟ้าไหม?',
  'เป็นสถานที่ไหม?',
  'พกพาติดตัวได้ไหม?',
  'มีสีสันสดใสไหม?',
  'เกี่ยวข้องกับน้ำหรือทะเลไหม?',
];

const BOT_DISCUSSIONS = [
  'เมื่อกี้มีคนถามนำแปลกๆ นะ สังเกตกันไหม?',
  'ฉันว่าคนทายคำถูกดูมั่นใจเกินไปหน่อยนะ!',
  'ลองย้อนดูคำถามบนๆ สิ มีคนถามจี้จุดมาก',
  'ใจเย็นๆ อย่าเพิ่งรีบโหวตคนทายถูกเสมอไปนะ อาจโดนหลอกก็ได้',
  'ฉันว่าฉันพอเดาออกแล้วว่าใครเป็นอินไซเดอร์…',
  'รอบนี้ทายเร็วมาก น่าสงสัยสุดๆ!',
];

export function pickBotIdentity(existingNames: Set<string>): { name: string; avatar: string } {
  for (let i = 0; i < BOT_NAMES.length; i++) {
    const candidate = BOT_NAMES[i];
    if (!existingNames.has(candidate.toLowerCase())) {
      return { name: candidate, avatar: `preset:${BOT_AVATARS[i % BOT_AVATARS.length]}` };
    }
  }
  const num = existingNames.size + 1;
  return { name: `บอท ${num}`, avatar: `preset:${BOT_AVATARS[num % BOT_AVATARS.length]}` };
}

export class BotManager {
  private scheduled = new Map<string, Map<string, NodeJS.Timeout>>();
  private lastPhase = new Map<string, GamePhase>();

  clearRoom(roomCode: string): void {
    const map = this.scheduled.get(roomCode);
    if (map) {
      for (const timer of map.values()) {
        clearTimeout(timer);
      }
      map.clear();
      this.scheduled.delete(roomCode);
    }
    this.lastPhase.delete(roomCode);
  }

  private scheduleOnce(roomCode: string, key: string, delayMs: number, fn: () => void): void {
    let map = this.scheduled.get(roomCode);
    if (!map) {
      map = new Map();
      this.scheduled.set(roomCode, map);
    }
    if (map.has(key)) return;

    const timer = setTimeout(() => {
      map?.delete(key);
      fn();
    }, delayMs);
    map.set(key, timer);
  }

  /**
   * Triggers autonomous bot behavior whenever the room state updates.
   * Deduplicates scheduled actions by key so 1-second timer ticks never spam or block bots.
   */
  onStateChange(
    room: ServerRoom,
    roomService: RoomService,
    broadcast: (r: ServerRoom) => void
  ): void {
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    if (bots.length === 0) return;

    const code = room.code;
    const prevPhase = this.lastPhase.get(code);
    if (prevPhase && prevPhase !== room.phase) {
      this.clearRoom(code);
    }
    this.lastPhase.set(code, room.phase);

    if (room.phase === 'ROLE_REVEAL') {
      bots
        .filter((b) => !b.isReady)
        .forEach((bot, idx) => {
          this.scheduleOnce(code, `role-ready:${bot.id}`, 700 + idx * 350, () => {
            if (room.phase !== 'ROLE_REVEAL' || bot.isReady) return;
            try {
              const transition = roomService.engine.setPlayerReady(room, bot.id, true);
              roomService.applyPhaseTimer(room, transition, (r) => {
                broadcast(r);
                this.onStateChange(r, roomService, broadcast);
              });
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
        });
      return;
    }

    if (room.phase === 'QUESTION') {
      // 1. If a bot is MASTER, answer any unanswered questions quickly
      const masterBot = bots.find((b) => b.role === 'MASTER');
      if (masterBot) {
        const unanswered = room.questions.filter((q) => q.answer === null);
        unanswered.forEach((q, idx) => {
          this.scheduleOnce(code, `answer:${q.id}`, 900 + idx * 500, () => {
            if (room.phase !== 'QUESTION') return;
            const liveQ = room.questions.find((item) => item.id === q.id);
            if (!liveQ || liveQ.answer !== null) return;
            const choices: AnswerType[] = ['YES', 'NO', 'NO', 'YES', 'MAYBE', 'UNKNOWN'];
            const pick = choices[crypto.randomInt(0, choices.length)];
            try {
              const transition = roomService.engine.answerQuestion(room, masterBot.id, q.id, pick);
              roomService.applyPhaseTimer(room, transition, (r) => {
                broadcast(r);
                this.onStateChange(r, roomService, broadcast);
              });
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
        });
      }

      // 2. Bots ask questions at a lively pace (first question in ~1.5s, then every ~3.5s)
      const askingBots = bots.filter((b) => b.role !== 'MASTER');
      if (askingBots.length > 0 && room.questions.length < 14) {
        const answeredCount = room.questions.filter((q) => q.answer !== null).length;
        const insiderBot = askingBots.find((b) => b.role === 'INSIDER');
        const humanIsMaster = Array.from(room.players.values()).some(
          (p) => !p.isBot && p.role === 'MASTER'
        );

        // If human is Master and has answered >= 4 questions, Insider bot guesses the word so the round completes naturally!
        if (humanIsMaster && insiderBot && room.secretWord && answeredCount >= 4) {
          this.scheduleOnce(code, 'insider-guess', 2200, () => {
            if (room.phase !== 'QUESTION' || !room.secretWord) return;
            try {
              const { transition } = roomService.engine.askQuestion(
                room,
                insiderBot.id,
                room.secretWord,
                'GUESS'
              );
              roomService.applyPhaseTimer(room, transition, (r) => {
                broadcast(r);
                this.onStateChange(r, roomService, broadcast);
              });
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
          return;
        }

        const delayMs = room.questions.length === 0 ? 1400 : 3200 + crypto.randomInt(0, 1800);
        this.scheduleOnce(code, `ask-q:${room.questions.length}`, delayMs, () => {
          if (room.phase !== 'QUESTION') return;
          const askedTexts = new Set(room.questions.map((q) => q.text));
          const remaining = BOT_QUESTIONS.filter((q) => !askedTexts.has(q));
          if (remaining.length === 0) return;
          const bot = askingBots[crypto.randomInt(0, askingBots.length)];
          const qText = remaining[crypto.randomInt(0, remaining.length)];
          try {
            const { transition } = roomService.engine.askQuestion(room, bot.id, qText, 'QUESTION');
            roomService.applyPhaseTimer(room, transition, (r) => {
              broadcast(r);
              this.onStateChange(r, roomService, broadcast);
            });
            broadcast(room);
            this.onStateChange(room, roomService, broadcast);
          } catch {
            // ignore
          }
        });
      }
      return;
    }

    if (room.phase === 'DISCUSSION') {
      if (room.messages.length === 0) {
        const speaker = bots[crypto.randomInt(0, bots.length)];
        this.scheduleOnce(code, 'discuss-msg-1', 1200, () => {
          if (room.phase !== 'DISCUSSION') return;
          const msg = BOT_DISCUSSIONS[crypto.randomInt(0, BOT_DISCUSSIONS.length)];
          try {
            roomService.engine.sendDiscussionMessage(room, speaker.id, msg);
            broadcast(room);
          } catch {
            // ignore
          }
        });
      }

      bots
        .filter((b) => !b.isReady)
        .forEach((bot, idx) => {
          this.scheduleOnce(code, `discuss-ready:${bot.id}`, 2400 + idx * 450, () => {
            if (room.phase !== 'DISCUSSION' || bot.isReady) return;
            try {
              const transition = roomService.engine.setPlayerReady(room, bot.id, true);
              roomService.applyPhaseTimer(room, transition, (r) => {
                broadcast(r);
                this.onStateChange(r, roomService, broadcast);
              });
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
        });
      return;
    }

    if (room.phase === 'VOTING' && room.voting) {
      const voting = room.voting;
      const eligibleBots = bots.filter((b) => voting.eligibleVoterIds.includes(b.id));

      if (voting.stage === 'GUESSER_VOTE') {
        eligibleBots
          .filter((b) => !voting.guesserVotes.has(b.id))
          .forEach((bot, idx) => {
            this.scheduleOnce(code, `vote-g:${bot.id}`, 900 + idx * 450, () => {
              if (room.phase !== 'VOTING' || room.voting?.stage !== 'GUESSER_VOTE') return;
              if (room.voting.guesserVotes.has(bot.id)) return;
              const voteYes =
                bot.role === 'INSIDER' && room.guesserId === bot.id
                  ? false
                  : crypto.randomInt(0, 100) < 45;
              try {
                const transition = roomService.engine.castGuesserVote(room, bot.id, voteYes);
                roomService.applyPhaseTimer(room, transition, (r) => {
                  broadcast(r);
                  this.onStateChange(r, roomService, broadcast);
                });
                broadcast(room);
                this.onStateChange(room, roomService, broadcast);
              } catch {
                // ignore
              }
            });
          });
      } else if (voting.stage === 'SUSPECT_VOTE') {
        eligibleBots
          .filter((b) => !voting.suspectVotes.has(b.id))
          .forEach((bot, idx) => {
            this.scheduleOnce(code, `vote-s:${bot.id}`, 900 + idx * 450, () => {
              if (room.phase !== 'VOTING' || room.voting?.stage !== 'SUSPECT_VOTE') return;
              if (room.voting.suspectVotes.has(bot.id)) return;
              const candidates = Array.from(room.players.values()).filter(
                (p) => p.role !== 'MASTER' && p.id !== bot.id
              );
              if (candidates.length === 0) return;
              const pick = candidates[crypto.randomInt(0, candidates.length)];
              try {
                const transition = roomService.engine.castSuspectVote(room, bot.id, pick.id);
                roomService.applyPhaseTimer(room, transition, (r) => {
                  broadcast(r);
                  this.onStateChange(r, roomService, broadcast);
                });
                broadcast(room);
                this.onStateChange(room, roomService, broadcast);
              } catch {
                // ignore
              }
            });
          });
      }
    }
  }
}
