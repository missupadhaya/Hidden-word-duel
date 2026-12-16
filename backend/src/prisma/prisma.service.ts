import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

interface QueuedWrite {
  label: string;
  operation: () => Promise<void>;
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly retryQueue: QueuedWrite[] = [];
  private readonly MAX_QUEUE_SIZE = 500;
  private retryInterval?: NodeJS.Timeout;
  private flushing = false;
  public isConnected = false;

  async onModuleInit() {
    await this.tryConnect();
    this.retryInterval = setInterval(() => {
      void this.flushRetryQueue();
    }, 5000);
  }

  async onModuleDestroy() {
    if (this.retryInterval) {
      clearInterval(this.retryInterval);
      this.retryInterval = undefined;
    }
    await this.flushRetryQueue();
    await this.$disconnect();
  }

  private async tryConnect(): Promise<boolean> {
    try {
      await this.$connect();
      this.isConnected = true;
      this.logger.log('Connected to PostgreSQL via Prisma');
      return true;
    } catch {
      this.isConnected = false;
      this.logger.warn('Initial DB connection failed; will rely on in-memory retry queue until DB is available.');
      return false;
    }
  }

  async enqueueWrite(label: string, operation: () => Promise<void>): Promise<void> {
    if (this.retryQueue.length > 0) {
      this.pushToQueue(label, operation);
      await this.flushRetryQueue();
      return;
    }

    try {
      await operation();
      this.isConnected = true;
    } catch (err) {
      this.isConnected = false;
      this.logger.warn(`DB write failed (${label}); queuing for retry: ${err instanceof Error ? err.message : String(err)}`);
      this.pushToQueue(label, operation);
    }
  }

  private pushToQueue(label: string, operation: () => Promise<void>): void {
    if (this.retryQueue.length >= this.MAX_QUEUE_SIZE) {
      this.retryQueue.shift();
      this.logger.warn('Retry queue full; dropped oldest queued DB write');
    }
    this.retryQueue.push({ label, operation });
  }

  async flushRetryQueue(): Promise<void> {
    if (this.flushing || this.retryQueue.length === 0) return;
    this.flushing = true;

    try {
      while (this.retryQueue.length > 0) {
        const next = this.retryQueue[0];
        try {
          await next.operation();
          this.isConnected = true;
          this.retryQueue.shift();
        } catch {
          this.isConnected = false;
          break;
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  getPendingWriteCount(): number {
    return this.retryQueue.length;
  }
}
