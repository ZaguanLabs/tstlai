import { Redis } from 'ioredis';
import { TranslationCache } from '../types';

export class RedisCache implements TranslationCache {
  private redis: Redis;
  private readonly initialConnection: Promise<void>;

  constructor(
    connectionString?: string,
    private ttl = 3600,
    keyPrefix = 'tstlai:',
    commandTimeout = 1000,
  ) {
    if (!Number.isSafeInteger(ttl) || ttl < 0) throw new Error('Invalid cache.ttl');
    if (!Number.isSafeInteger(commandTimeout) || commandTimeout < 1)
      throw new Error('Invalid cache.commandTimeout');
    const url = connectionString || process.env.REDIS_URL;
    const options = {
      keyPrefix,
      commandTimeout,
      connectTimeout: commandTimeout,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    };
    this.redis = url ? new Redis(url, options) : new Redis(options);
    this.redis.on('error', (err) => console.error('[RedisCache] Error:', err));

    // Share one bounded wait for the initial handshake. The offline queue stays
    // disabled so failed attempts and later outages still fall back promptly.
    this.initialConnection = new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.redis.off('ready', finish);
        this.redis.off('close', finish);
        this.redis.off('end', finish);
        resolve();
      };
      const timer = setTimeout(finish, commandTimeout);
      timer.unref?.();
      this.redis.once('ready', finish);
      this.redis.once('close', finish);
      this.redis.once('end', finish);
    });
  }

  async get(key: string): Promise<string | null> {
    return (await this.getMany([key]))[0];
  }

  async getMany(keys: string[]): Promise<(string | null)[]> {
    if (!keys.length) return [];
    try {
      await this.initialConnection;
      return await this.redis.mget(...keys);
    } catch (error) {
      console.error('[RedisCache] Get Error:', error);
      return keys.map(() => null);
    }
  }

  async set(key: string, value: string): Promise<void> {
    await this.setMany([[key, value]]);
  }

  async setMany(entries: [string, string][]): Promise<void> {
    if (!entries.length) return;
    try {
      await this.initialConnection;
      const pipeline = this.redis.pipeline();
      for (const [key, value] of entries) {
        if (this.ttl > 0) pipeline.set(key, value, 'EX', this.ttl);
        else pipeline.set(key, value);
      }
      const results = await pipeline.exec();
      const failure = results?.find(([error]) => error)?.[0];
      if (failure) throw failure;
    } catch (error) {
      console.error('[RedisCache] Set Error:', error);
    }
  }

  async disconnect(): Promise<void> {
    // Disconnect immediately: shutdown must not wait for an unavailable Redis server.
    this.redis.disconnect();
  }
}
