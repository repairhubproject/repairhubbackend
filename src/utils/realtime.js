// Socket.IO singleton for live repair-status and notification updates.
// Clients connect with: io(url, { auth: { token: '<jwt>' } }) and receive
// "notification" events in their private user room.
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../middleware/auth.js';

let io = null;

export async function initRealtime(httpServer) {
  const { Server } = await import('socket.io');
  io = new Server(httpServer, { cors: { origin: '*' } });

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));
      const payload = jwt.verify(token, JWT_SECRET);
      socket.userId = payload.id;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.userId}`);
  });
  return io;
}

// No-op until initRealtime runs (e.g. in tests), so callers never need a guard.
export function emitToUser(userId, event, payload) {
  if (io) io.to(`user:${userId}`).emit(event, payload);
}
