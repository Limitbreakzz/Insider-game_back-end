import { Router } from 'express';
import { createRoomController } from '../controllers/roomController.js';
import type { RoomService } from '../services/RoomService.js';

export function createApiRouter(roomService: RoomService): Router {
  const router = Router();
  const controller = createRoomController(roomService);

  router.get('/health', controller.health);
  router.get('/config/defaults', controller.getDefaults);
  router.get('/rooms/:code', controller.getPublicRoomInfo);

  return router;
}
