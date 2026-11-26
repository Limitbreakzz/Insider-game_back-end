import type { Request, Response } from 'express';
import { DEFAULT_GAME_CONFIG } from '../config/gameDefaults.js';
import type { RoomService } from '../services/RoomService.js';

export function createRoomController(roomService: RoomService) {
  return {
    health(_req: Request, res: Response): void {
      res.json({ ok: true, status: 'healthy', timestamp: Date.now() });
    },

    getDefaults(_req: Request, res: Response): void {
      res.json({ ok: true, config: DEFAULT_GAME_CONFIG });
    },

    getPublicRoomInfo(req: Request, res: Response): void {
      const code = String(req.params.code ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(code)) {
        res.status(400).json({ ok: false, error: 'Invalid room code format.' });
        return;
      }

      const info = roomService.getPublicRoomInfo(code);
      if (!info) {
        res.status(404).json({
          ok: false,
          exists: false,
          error: 'Room not found.',
        });
        return;
      }

      // Strictly public metadata only — never exposes secretWord, roles, or tokens
      res.json({ ok: true, room: info });
    },
  };
}
