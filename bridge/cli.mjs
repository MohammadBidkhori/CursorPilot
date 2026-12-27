const BASE_URL = (process.env.BRIDGE_URL || 'http://127.0.0.1:49321').replace(/\/+$/, '');

async function api(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

const [, , cmd, ...rest] = process.argv;

async function main() {
  switch (cmd) {
    case 'status': {
      const data = await api('/health');
      console.log(JSON.stringify(data, null, 2));
      break;
    }

    case 'state': {
      const data = await api('/agent/state');
      console.log(JSON.stringify(data, null, 2));
      break;
    }

    case 'snapshot': {
      const data = await api('/agent/command', {
        method: 'POST',
        body: JSON.stringify({ type: 'snapshot' }),
      });
      if (data.result?.compactSnapshot) {
        console.log(data.result.compactSnapshot);
        console.log(`\n--- estTokens: ${data.result.estTokens || 0} ---`);
      } else {
        console.log(JSON.stringify(data, null, 2));
      }
      break;
    }

    case 'act': {
      const raw = rest.join(' ');
      if (!raw) {
        throw new Error('Usage: node bridge/cli.mjs act \'{"action":"click","id":1,"thought":"..."}\'');
      }
      const action = JSON.parse(raw);
      const data = await api('/agent/command', {
        method: 'POST',
        body: JSON.stringify({ type: 'action', action }),
      });
      console.log('Result:', JSON.stringify(data.result?.result || data.result, null, 2));
      if (data.result?.compactSnapshot) {
        console.log('\n--- Updated Snapshot ---');
        console.log(data.result.compactSnapshot);
      }
      break;
    }

    case 'say': {
      const text = rest.join(' ');
      if (!text) throw new Error('Usage: node bridge/cli.mjs say "<message>"');
      const data = await api('/agent/command', {
        method: 'POST',
        body: JSON.stringify({ type: 'message', text }),
      });
      console.log(JSON.stringify(data, null, 2));
      break;
    }

    case 'reply': {
      const text = rest.join(' ');
      if (!text) throw new Error('Usage: node bridge/cli.mjs reply "<summary>"');
      const data = await api('/agent/command', {
        method: 'POST',
        body: JSON.stringify({ type: 'done', text }),
      });
      console.log(JSON.stringify(data, null, 2));
      break;
    }

    case 'wait-task': {
      const intervalMs = Math.max(300, Number(rest[0]) || 1000);
      while (true) {
        const data = await api('/agent/state');
        if (Array.isArray(data.tasks) && data.tasks.length > 0) {
          const latest = data.tasks[data.tasks.length - 1];
          console.log(JSON.stringify({
            task: latest,
            pendingCount: data.tasks.length,
            tab: data.tab,
            estTokens: data.estTokens,
            compactSnapshot: data.compactSnapshot,
          }, null, 2));
          break;
        }
        await new Promise((r) => setTimeout(r, intervalMs));
      }
      break;
    }

    default:
      console.log([
        'CursorPilot Bridge CLI',
        'Commands:',
        '  node bridge/cli.mjs status',
        '  node bridge/cli.mjs state',
        '  node bridge/cli.mjs wait-task [intervalMs]',
        '  node bridge/cli.mjs snapshot',
        '  node bridge/cli.mjs act \'{"action":"click","id":3,"thought":"Clicking search"}\'',
        '  node bridge/cli.mjs say "Working on it..."',
        '  node bridge/cli.mjs reply "Done!"',
      ].join('\n'));
      process.exitCode = cmd ? 1 : 0;
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
