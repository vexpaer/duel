import type { Env } from './env';
import { RoomDirectoryDO } from './RoomDirectoryDO';
import { GameRoomDO } from './GameRoomDO';

export { RoomDirectoryDO, GameRoomDO };

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (path === '/api/health') {
      return Response.json({ ok: true, service: 'duel-fps', ts: Date.now() }, { headers: corsHeaders() });
    }

    if (path === '/api/rooms' && request.method === 'GET') {
      const dirId = env.ROOM_DIRECTORY.idFromName('global');
      const dirStub = env.ROOM_DIRECTORY.get(dirId);
      const res = await dirStub.fetch('https://dir/rooms');
      const data = await res.json();
      return Response.json(data, { headers: corsHeaders() });
    }

    if (path === '/api/rooms' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        name?: string;
        presetId?: string;
        mapId?: string;
        maxPlayers?: number;
        isPublic?: boolean;
        ruleset?: unknown;
      };
      const dirId = env.ROOM_DIRECTORY.idFromName('global');
      const dirStub = env.ROOM_DIRECTORY.get(dirId);
      const createRes = await dirStub.fetch('https://dir/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const { code } = (await createRes.json()) as { code: string };

      const roomId = env.GAME_ROOM.idFromName(code);
      const roomStub = env.GAME_ROOM.get(roomId);
      await roomStub.fetch('https://room/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          name: body.name,
          presetId: body.presetId,
          isPublic: body.isPublic,
          ruleset: body.ruleset,
        }),
      });

      return Response.json(
        {
          code,
          inviteUrl: `${url.origin}/?room=${code}`,
        },
        { headers: corsHeaders() },
      );
    }

    const wsMatch = path.match(/^\/api\/rooms\/([A-Za-z0-9]+)\/ws$/);
    if (wsMatch) {
      const code = wsMatch[1].toUpperCase();
      const roomId = env.GAME_ROOM.idFromName(code);
      const roomStub = env.GAME_ROOM.get(roomId);
      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('code', code);
      return roomStub.fetch(
        new Request(forwardUrl.toString(), request) as unknown as Parameters<typeof roomStub.fetch>[0],
      ) as unknown as Response;
    }

    const roomInfoMatch = path.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/);
    if (roomInfoMatch && request.method === 'GET') {
      const code = roomInfoMatch[1].toUpperCase();
      const roomId = env.GAME_ROOM.idFromName(code);
      const roomStub = env.GAME_ROOM.get(roomId);
      const res = await roomStub.fetch('https://room/info');
      const data = await res.json();
      return Response.json(data, { headers: corsHeaders() });
    }

    const replayMatch = path.match(/^\/api\/replays\/([A-Za-z0-9]+)$/);
    if (replayMatch && request.method === 'GET') {
      const code = replayMatch[1].toUpperCase();
      if (env.REPLAY_BUCKET) {
        const obj = await env.REPLAY_BUCKET.get(`replays/${code}.duelreplay`);
        if (obj) {
          return new Response(obj.body as unknown as BodyInit, {
            headers: {
              ...corsHeaders(),
              'Content-Type': 'application/octet-stream',
              'Content-Disposition': `attachment; filename="duel-${code}.duelreplay"`,
            },
          });
        }
      }

      const dirId = env.ROOM_DIRECTORY.idFromName('global');
      const dirStub = env.ROOM_DIRECTORY.get(dirId);
      const metaRes = await dirStub.fetch(`https://dir/replays/${code}`);
      if (!metaRes.ok) {
        return new Response('Replay not found', { status: 404, headers: corsHeaders() });
      }
      const meta = (await metaRes.json()) as { roomCode: string };
      const roomId = env.GAME_ROOM.idFromName(meta.roomCode.toUpperCase());
      const roomStub = env.GAME_ROOM.get(roomId);
      const blobRes = await roomStub.fetch(`https://room/replay/${code}`);
      if (!blobRes.ok) {
        return new Response('Replay blob expired', { status: 404, headers: corsHeaders() });
      }
      const bytes = await blobRes.arrayBuffer();
      return new Response(bytes, {
        headers: {
          ...corsHeaders(),
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="duel-${code}.duelreplay"`,
        },
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(
        request as unknown as Parameters<typeof env.ASSETS.fetch>[0],
      ) as unknown as Response;
    }

    return new Response('DUEL Worker API Ready', { status: 200 });
  },
};
