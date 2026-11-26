import crypto from 'node:crypto';
import type { AnswerType } from '../types/game.js';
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

const BOT_AVATARS = ['fox', 'cat', 'owl', 'bear', 'rabbit', 'panda', 'dog', 'koala'];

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
  'ราคาแพงไหม?',
  'พกพาติดตัวได้ไหม?',
  'มีสีสันสดใสไหม?',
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
  private scheduled = new Map<string, NodeJS.Timeout[]>();

  clearRoom(roomCode: string): void {
    const timers = this.scheduled.get(roomCode);
    if (timers) {
      timers.forEach((t) => clearTimeout(t));
      this.scheduled.delete(roomCode);
    }
  }

  private schedule(roomCode: string, delayMs: number, fn: () => void): void {
    const list = this.scheduled.get(roomCode) ?? [];
    const timer = setTimeout(() => {
      const current = this.scheduled.get(roomCode);
      if (current) {
        const idx = current.indexOf(timer);
        if (idx >= 0) current.splice(idx, 1);
      }
      fn();
    }, delayMs);
    list.push(timer);
    this.scheduled.set(roomCode, list);
  }

  /**
   * Triggers autonomous bot behavior whenever the room state updates.
   */
  onStateChange(
    room: ServerRoom,
    roomService: RoomService,
    broadcast: (r: ServerRoom) => void
  ): void {
    const bots = Array.from(room.players.values()).filter((p) => p.isBot);
    if (bots.length === 0) return;

    const code = room.code;

    if (room.phase === 'ROLE_REVEAL') {
      bots
        .filter((b) => !b.isReady)
        .forEach((bot, idx) => {
          this.schedule(code, 900 + idx * 450, () => {
            if (room.phase !== 'ROLE_REVEAL' || bot.isReady) return;
            try {
              const transition = roomService.engine.setPlayerReady(room, bot.id, true);
              roomService.applyPhaseTimer(room, transition, broadcast);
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
      // 1. If a bot is MASTER, answer any unanswered questions automatically
      const masterBot = bots.find((b) => b.role === 'MASTER');
      if (masterBot) {
        const unanswered = room.questions.filter((q) => q.answer === null);
        unanswered.forEach((q, idx) => {
          this.schedule(code, 1200 + idx * 700, () => {
            if (room.phase !== 'QUESTION') return;
            const liveQ = room.questions.find((item) => item.id === q.id);
            if (!liveQ || liveQ.answer !== null) return;
            const choices: AnswerType[] = ['YES', 'NO', 'NO', 'YES', 'UNKNOWN'];
            const pick = choices[crypto.randomInt(0, choices.length)];
            try {
              const transition = roomService.engine.answerQuestion(room, masterBot.id, q.id, pick);
              roomService.applyPhaseTimer(room, transition, broadcast);
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
        });
      }

      // 2. Schedule occasional bot questions if few questions have been asked
      const existingTimers = this.scheduled.get(code)?.length ?? 0;
      if (existingTimers < 2 && room.questions.length < 14) {
        const askingBots = bots.filter((b) => b.role !== 'MASTER');
        if (askingBots.length > 0) {
          const bot = askingBots[crypto.randomInt(0, askingBots.length)];
          this.schedule(code, 4500 + crypto.randomInt(0, 3500), () => {
            if (room.phase !== 'QUESTION') return;
            const askedTexts = new Set(room.questions.map((q) => q.text));
            const remaining = BOT_QUESTIONS.filter((q) => !askedTexts.has(q));
            if (remaining.length === 0) return;
            const qText = remaining[crypto.randomInt(0, remaining.length)];
            try {
              const { transition } = roomService.engine.askQuestion(room, bot.id, qText, 'QUESTION');
              roomService.applyPhaseTimer(room, transition, broadcast);
              broadcast(room);
              this.onStateChange(room, roomService, broadcast);
            } catch {
              // ignore
            }
          });
        }
      }
      return;
    }

    if (room.phase === 'DISCUSSION') {
      // Bots drop 1-2 fun Thai deduction comments and mark ready
      if (room.messages.length === 0) {
        const speaker = bots[crypto.randomInt(0, bots.length)];
        this.schedule(code, 1400, () => {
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
          this.schedule(code, 3200 + idx * 600, () => {
            if (room.phase !== 'DISCUSSION' || bot.isReady) return;
            try {
              const transition = roomService.engine.setPlayerReady(room, bot.id, true);
              roomService.applyPhaseTimer(room, transition, broadcast);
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
            this.schedule(code, 1200 + idx * 550, () => {
              if (room.phase !== 'VOTING' || room.voting?.stage !== 'GUESSER_VOTE') return;
              if (room.voting.guesserVotes.has(bot.id)) return;
              // Insider bots vote NO if they guessed; others randomly vote YES/NO
              const voteYes =
                bot.role === 'INSIDER' && room.guesserId === bot.id
                  ? false
                  : crypto.randomInt(0, 100) < 45;
              try {
                const transition = roomService.engine.castGuesserVote(room, bot.id, voteYes);
                roomService.applyPhaseTimer(room, transition, broadcast);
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
            this.schedule(code, 1200 + idx * 550, () => {
              if (room.phase !== 'VOTING' || room.voting?.stage !== 'SUSPECT_VOTE') return;
              if (room.voting.suspectVotes.has(bot.id)) return;
              const candidates = Array.from(room.players.values()).filter(
                (p) => p.role !== 'MASTER' && p.id !== bot.id
              );
              if (candidates.length === 0) return;
              const pick = candidates[crypto.randomInt(0, candidates.length)];
              try {
                const transition = roomService.engine.castSuspectVote(room, bot.id, pick.id);
                roomService.applyPhaseTimer(room, transition, broadcast);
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
