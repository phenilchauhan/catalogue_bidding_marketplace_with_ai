import { Server as HttpServer } from 'http';
import { Server } from 'socket.io';

let io: Server | null = null;

export function initRealtime(server: HttpServer, corsOrigins: string[]): Server {
  io = new Server(server, {
    cors: { origin: corsOrigins, credentials: true },
  });
  io.on('connection', (socket) => {
    socket.on('join', (productId: number) => {
      socket.join(`product:${productId}`);
    });
    socket.on('leave', (productId: number) => {
      socket.leave(`product:${productId}`);
    });
  });
  return io;
}

export function getIo(): Server | null { return io; }

export function emitBid(productId: number, payload: any): void {
  io?.to(`product:${productId}`).emit('bid', payload);
  // Anyone browsing the catalogue also needs the new price / bid count.
  io?.emit('catalog_changed', { productId, amount_cents: payload?.amount_cents ?? null });
}

export function emitAuctionClosed(productId: number, payload: any): void {
  io?.to(`product:${productId}`).emit('auction_closed', payload);
  io?.emit('catalog_changed', { productId, status: payload?.status ?? null });
}