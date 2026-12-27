import {
  formatCompactSnapshot,
  computeSnapshotDiff,
  estimateTokens,
} from '../extension/lib/protocol.js';

function makeScenario(name, url, title, elementCount, rawHtmlChars, textExcerpt) {
  const elements = [];
  const tags = ['a', 'button', 'input', 'a', 'select'];
  for (let i = 1; i <= elementCount; i++) {
    const tag = tags[i % tags.length];
    const el = {
      id: i,
      tag,
      x: (i * 73) % 1200,
      y: (i * 41) % 800,
      inViewport: i <= 25,
    };
    if (tag === 'a') {
      el.text = `Navigation Link ${i}`;
      el.href = `/section-${i}`;
    } else if (tag === 'button') {
      el.text = `Action ${i}`;
    } else if (tag === 'input') {
      el.type = i % 2 === 0 ? 'email' : 'text';
      el.placeholder = `Field ${i}`;
      el.name = `field_${i}`;
    } else if (tag === 'select') {
      el.name = `opt_${i}`;
      el.options = ['Option A', 'Option B', 'Option C'];
    }
    elements.push(el);
  }

  const snap1 = {
    url,
    title,
    scroll: { x: 0, y: 0, maxY: 1600, vw: 1280, vh: 800 },
    headings: [{ tag: 'h1', text: title }],
    elements,
    textExcerpt,
  };

  // Simulate typing into one input on step 2
  const snap2 = {
    ...snap1,
    elements: elements.map((el) =>
      el.id === 3 ? { ...el, value: 'user@example.com' } : el
    ),
  };

  const rawHtmlTokens = Math.ceil(rawHtmlChars / 4);
  const fullJsonTokens = estimateTokens(JSON.stringify(snap1));
  const compactText = formatCompactSnapshot(snap1);
  const compactTokens = estimateTokens(compactText);
  const diff = computeSnapshotDiff(snap1, snap2);
  const deltaTokens = estimateTokens(diff.text);

  const vsHtml = (((rawHtmlTokens - compactTokens) / rawHtmlTokens) * 100).toFixed(1);
  const vsJson = (((fullJsonTokens - compactTokens) / fullJsonTokens) * 100).toFixed(1);
  const deltaSavings = (((compactTokens - deltaTokens) / compactTokens) * 100).toFixed(1);

  return {
    name,
    elementCount,
    rawHtmlTokens,
    fullJsonTokens,
    compactTokens,
    deltaTokens,
    vsHtml,
    vsJson,
    deltaSavings,
    isDelta: diff.isDelta,
  };
}

const scenarios = [
  makeScenario(
    'Login / Auth Form',
    'https://example.com/login',
    'Sign in to Example',
    8,
    18000,
    'Sign in to your account to continue. Enter your email and password below.'
  ),
  makeScenario(
    'E-Commerce Product Page',
    'https://shop.example.com/item/123',
    'Wireless Noise-Canceling Headphones',
    45,
    115000,
    'Experience studio-grade sound with active noise cancellation, 40-hour battery life, and fast USB-C charging.'
  ),
  makeScenario(
    'Large Portal / Docs Page',
    'https://portal.example.com/dashboard',
    'Developer Portal & Knowledge Base',
    90,
    240000,
    'Welcome to the developer portal. Browse guides, manage API keys, inspect usage metrics, and configure webhooks.'
  ),
];

console.log('| Page Type | Elements | Raw HTML | JSON DOM | CursorPilot v1.1 Compact | Step-2 Delta | Savings vs HTML | Delta Savings |');
console.log('| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |');
for (const s of scenarios) {
  console.log(
    `| ${s.name} | ${s.elementCount} | ~${s.rawHtmlTokens.toLocaleString()} | ~${s.fullJsonTokens.toLocaleString()} | **~${s.compactTokens.toLocaleString()}** | **~${s.deltaTokens.toLocaleString()}** | **${s.vsHtml}%** | **${s.deltaSavings}%** |`
  );
}
