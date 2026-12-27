import http from 'node:http';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error(`Invalid JSON body: ${err.message}`));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function createBridgeServer() {
  const state = {
    startedAt: Date.now(),
    lastHeartbeatAt: 0,
    running: false,
    tab: null,
    latestSnapshot: null,
    latestCompactSnapshot: '',
    latestEstTokens: 0,
    tasks: [],
    commandQueue: [],
    pendingResults: new Map(), // cmdId -> { resolve, timer }
  };

  function isExtConnected() {
    return state.lastHeartbeatAt > 0 && Date.now() - state.lastHeartbeatAt < 10000;
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          uptimeMs: Date.now() - state.startedAt,
          extConnected: isExtConnected(),
          lastHeartbeatAt: state.lastHeartbeatAt || null,
          pendingTasks: state.tasks.length,
          queuedCommands: state.commandQueue.length,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/ext/heartbeat') {
        const body = await readJsonBody(req);
        state.lastHeartbeatAt = Date.now();
        state.running = Boolean(body.running);
        if (body.tab) state.tab = body.tab;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && pathname === '/ext/task') {
        const body = await readJsonBody(req);
        state.lastHeartbeatAt = Date.now();
        const taskId = crypto.randomUUID();
        if (body.tab) state.tab = body.tab;
        if (body.snapshot) state.latestSnapshot = body.snapshot;
        if (typeof body.compactSnapshot === 'string') {
          state.latestCompactSnapshot = body.compactSnapshot;
        }
        if (typeof body.estTokens === 'number') state.latestEstTokens = body.estTokens;

        const entry = {
          taskId,
          task: String(body.task || ''),
          language: body.language || 'fa',
          tab: state.tab,
          createdAt: Date.now(),
        };
        state.tasks.push(entry);
        state.running = true;
        sendJson(res, 200, { ok: true, taskId });
        return;
      }

      if (req.method === 'GET' && pathname === '/ext/poll') {
        state.lastHeartbeatAt = Date.now();
        const command = state.commandQueue.shift() || null;
        sendJson(res, 200, { ok: true, command });
        return;
      }

      if (req.method === 'POST' && pathname === '/ext/result') {
        const body = await readJsonBody(req);
        state.lastHeartbeatAt = Date.now();
        if (body.tab) state.tab = body.tab;
        if (body.snapshot) state.latestSnapshot = body.snapshot;
        if (typeof body.compactSnapshot === 'string') {
          state.latestCompactSnapshot = body.compactSnapshot;
        }
        if (typeof body.estTokens === 'number') state.latestEstTokens = body.estTokens;

        const pending = state.pendingResults.get(body.id);
        if (pending) {
          clearTimeout(pending.timer);
          state.pendingResults.delete(body.id);
          pending.resolve(body);
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'GET' && pathname === '/agent/state') {
        sendJson(res, 200, {
          ok: true,
          extConnected: isExtConnected(),
          running: state.running,
          tab: state.tab,
          tasks: state.tasks,
          estTokens: state.latestEstTokens,
          compactSnapshot: state.latestCompactSnapshot,
        });
        return;
      }

      if (req.method === 'POST' && pathname === '/agent/clear-tasks') {
        state.tasks = [];
        state.running = false;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (req.method === 'POST' && pathname === '/agent/command') {
        const body = await readJsonBody(req);
        const cmdId = crypto.randomUUID();
        const timeoutMs = Math.max(1000, Math.min(60000, Number(body.timeoutMs) || 20000));
        const command = { ...body, id: cmdId };
        delete command.timeoutMs;

        if (command.type === 'done') {
          state.running = false;
          state.tasks = [];
        }

        const resultPromise = new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            state.pendingResults.delete(cmdId);
            reject(new Error(`Timed out waiting for extension result (${timeoutMs}ms)`));
          }, timeoutMs);
          state.pendingResults.set(cmdId, { resolve, timer });
        });

        state.commandQueue.push(command);

        try {
          const result = await resultPromise;
          sendJson(res, 200, { ok: true, id: cmdId, result });
        } catch (err) {
          sendJson(res, 504, { ok: false, id: cmdId, error: err.message });
        }
        return;
      }

      sendJson(res, 404, { ok: false, error: `Not found: ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err.message });
    }
  });

  return { server, state };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT || 49321);
  const { server } = createBridgeServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`CursorPilot Local Agent Bridge listening on http://127.0.0.1:${port}`);
    console.log('Press Ctrl+C to stop.');
  });
}
