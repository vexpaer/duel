import type { DurableObjectNamespace, Fetcher, R2Bucket } from '@cloudflare/workers-types';

export interface Env {
  ASSETS: Fetcher;
  ROOM_DIRECTORY: DurableObjectNamespace;
  GAME_ROOM: DurableObjectNamespace;
  REPLAY_BUCKET?: R2Bucket;
}
