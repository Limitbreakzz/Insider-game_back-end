import type { GamePhase, TimerState } from '../types/game.js';

interface ActiveTimer {
  phase: GamePhase;
  durationSec: number;
  endsAt: number;
  flippedFromElapsedSec?: number;
  timeoutId: NodeJS.Timeout;
  intervalId: NodeJS.Timeout;
}

export class TimerManager {
  private timers = new Map<string, ActiveTimer>();

  start(
    roomCode: string,
    phase: GamePhase,
    durationSec: number,
    onTick: () => void,
    onExpire: () => void,
    flippedFromElapsedSec?: number
  ): TimerState {
    this.clear(roomCode);

    const safeDuration = Math.max(1, Math.round(durationSec));
    const endsAt = Date.now() + safeDuration * 1000;

    const intervalId = setInterval(() => {
      onTick();
    }, 1000);

    const timeoutId = setTimeout(() => {
      this.clear(roomCode);
      onExpire();
    }, safeDuration * 1000);

    this.timers.set(roomCode, {
      phase,
      durationSec: safeDuration,
      endsAt,
      flippedFromElapsedSec,
      timeoutId,
      intervalId,
    });

    return {
      phase,
      durationSec: safeDuration,
      remainingSec: safeDuration,
      endsAt,
      flippedFromElapsedSec,
    };
  }

  clear(roomCode: string): void {
    const existing = this.timers.get(roomCode);
    if (existing) {
      clearTimeout(existing.timeoutId);
      clearInterval(existing.intervalId);
      this.timers.delete(roomCode);
    }
  }

  getState(roomCode: string, currentPhase: GamePhase): TimerState {
    const active = this.timers.get(roomCode);
    if (!active || active.phase !== currentPhase) {
      return {
        phase: currentPhase,
        durationSec: 0,
        remainingSec: 0,
        endsAt: null,
      };
    }

    const remainingSec = Math.max(0, Math.ceil((active.endsAt - Date.now()) / 1000));
    return {
      phase: active.phase,
      durationSec: active.durationSec,
      remainingSec,
      endsAt: active.endsAt,
      flippedFromElapsedSec: active.flippedFromElapsedSec,
    };
  }

  clearAll(): void {
    for (const code of this.timers.keys()) {
      this.clear(code);
    }
  }
}
