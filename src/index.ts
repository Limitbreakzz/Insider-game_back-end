import http from 'node:http';
import { Server } from 'socket.io';
import { createApp, resolveCorsOrigin } from './app.js';
import { RoomService } from './services/RoomService.js';
import { registerSocketHandlers } from './socket/socketHandler.js';

const PORT = Number(process.env.PORT ?? 3001);

const roomService = new RoomService();
const app = createApp(roomService);
const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: resolveCorsOrigin(),
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

registerSocketHandlers(io, roomService);

httpServer.listen(PORT, () => {
  console.log(`[Insider Server] listening on http://localhost:${PORT}`);
});

const shutdown = () => {
  roomService.timers.clearAll();
  io.close();
  httpServer.close(() => process.exit(0));
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
