import { Redis } from 'ioredis';

export interface OutboxDispatchMessage {
  jobId: string;
  investigationId: string;
  jobType: string;
  payload: Record<string, unknown>;
}

export interface OutboxDispatchResult {
  dispatched: boolean;
  fallback?: 'db_outbox_only';
  reason?: string;
}

export interface OutboxDispatcher {
  dispatch(message: OutboxDispatchMessage): Promise<OutboxDispatchResult>;
  close(): Promise<void>;
}

export class RedisOutboxDispatcher implements OutboxDispatcher {
  private readonly redisUrl: string | undefined;
  private readonly streamKey: string;
  private client: Redis | undefined;

  constructor(redisUrl: string | undefined, streamKey = 'trustlayer:outbox') {
    this.redisUrl = redisUrl;
    this.streamKey = streamKey;
  }

  async dispatch(message: OutboxDispatchMessage): Promise<OutboxDispatchResult> {
    if (!this.redisUrl) {
      return {
        dispatched: false,
        fallback: 'db_outbox_only',
        reason: 'REDIS_URL is not configured; job remains queued in outbox_jobs',
      };
    }

    try {
      if (!this.client) {
        this.client = new Redis(this.redisUrl, {
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableReadyCheck: true,
        });
      }

      if (this.client.status === 'wait') {
        await this.client.connect();
      }

      await this.client.xadd(
        this.streamKey,
        '*',
        'jobId',
        message.jobId,
        'investigationId',
        message.investigationId,
        'jobType',
        message.jobType,
        'payload',
        JSON.stringify(message.payload),
      );

      return { dispatched: true };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : 'Unknown Redis dispatch error';
      return {
        dispatched: false,
        fallback: 'db_outbox_only',
        reason: `Redis dispatch failed (${reason}); job remains queued in outbox_jobs`,
      };
    }
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => undefined);
      this.client = undefined;
    }
  }
}
