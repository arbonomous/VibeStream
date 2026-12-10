import { Redis } from "ioredis";

type SavedSuggestion = {
  id: string;
  text: string;
  author: string;
  voters: string[];
  accepted?: boolean;
};
type SavedState = {
  startedAt: number | null;
  viewers: number;
  status: string | null;
  queue: SavedSuggestion[];
};
const limiter = `local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],5000) end; return n`;
export class RedisState {
  private client: Redis;
  private prefix: string;
  constructor(url: string, prefix: string) {
    if (!/^[A-Za-z0-9_-]{1,56}$/.test(prefix))
      throw new Error("Invalid Redis state namespace");
    this.prefix = `vibestream:${prefix}:`;
    this.client = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      commandTimeout: 1800,
      connectTimeout: 1800,
    });
    this.client.on("error", () => {});
  }
  async ready() {
    await this.client.connect();
    await this.client.ping();
  }
  async limit(room: string, conn: string, max = 12) {
    return (
      Number(
        await this.client.eval(
          limiter,
          1,
          `${this.prefix}rate:${room}:${conn}`,
        ),
      ) <= max
    );
  }
  async loadQueue(room: string): Promise<SavedSuggestion[]> {
    const raw = await this.client.get(`${this.prefix}queue:${room}`);
    if (!raw) return [];
    const queue = JSON.parse(raw) as SavedSuggestion[];
    if (!Array.isArray(queue) || queue.length > 30)
      throw new Error("Invalid room queue");
    return queue;
  }
  async save(room: string, state: SavedState) {
    // No raw chat, prompts, patches, media or room codes are copied into Redis.
    const { queue, ...live } = state;
    const results = await this.client
      .multi()
      .set(`${this.prefix}queue:${room}`, JSON.stringify(queue), "EX", 3600)
      .set(`${this.prefix}live:${room}`, JSON.stringify(live), "EX", 70)
      .exec();
    if (!results || results.some(([error]) => error))
      throw new Error("Redis state was not saved");
  }
  async heartbeat(room: string, state: Omit<SavedState, "queue">) {
    await this.client.set(
      `${this.prefix}live:${room}`,
      JSON.stringify(state),
      "EX",
      70,
    );
  }
}
