<div align="center">

<img src="store/promo-marquee-1400x560.png" alt="CursorPilot Banner" width="100%" />

# CursorPilot

**The open-source, ultra-low-token AI browser agent with an animated on-page mouse cursor.**

*An open, Bring-Your-Own-Key alternative inspired by Claude in Chrome — supporting Gemini, OpenAI, Anthropic Claude, OpenRouter, Ollama, and Local Agent Bridges.*

[![CI](https://github.com/MohammadBidkhori/CursorPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/MohammadBidkhori/CursorPilot/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.3.0-d97757?style=flat-square)](https://github.com/MohammadBidkhori/CursorPilot/releases)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-34d399?style=flat-square)](extension/manifest.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square)](LICENSE)

**[English](README.md)** · **[🇮🇷 فارسی](README.fa.md)** · **[Store Listing](store/STORE_LISTING.md)** · **[Privacy Policy](PRIVACY_POLICY.md)** · **[Releases](https://github.com/MohammadBidkhori/CursorPilot/releases)**

</div>

---

## Why CursorPilot?

Most AI browser agents burn **thousands of tokens per click** by dumping raw HTML or sending heavy screenshots on every single turn.

**CursorPilot v1.3** flips that around: it uses **symbolic DOM compression**, **delta diffing**, **multi-action batching**, **goal-relevance scoring**, and **prompt caching** to achieve up to **65.8% token reduction vs. full JSON DOM snapshots** and **up to 97.1% smaller follow-up turns** — while giving you a smooth, Claude-inspired **animated AI mouse cursor** right on your screen.

### Token Efficiency Benchmark

Measured with [`node scripts/benchmark-tokens.mjs`](scripts/benchmark-tokens.mjs) on synthetic test fixtures:

| Page Type | Elements | JSON DOM | CursorPilot v1.3 Compact | Step-2 Delta | Savings vs JSON | Delta Savings |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Login / Auth Form | 8 | ~267 | **~102** | **~24** | **61.8%** | **76.5%** |
| E-Commerce Product Page | 45 | ~1,255 | **~446** | **~24** | **64.5%** | **94.6%** |
| Large Portal / Docs Page | 90 | ~2,436 | **~834** | **~24** | **65.8%** | **97.1%** |

> *Scenarios are synthetic fixtures and estimates use `Math.ceil(chars / 4)`. Actual token counts vary slightly by tokenizer.*

---

## Key Features

- **Living Human-Like AI Cursor (Shadow DOM Isolated)** — Glides along a natural **quadratic Bézier curve** with fading terracotta motion trails, glowing coral aura, breathing thinking indicator, click-press scale animation, highlight boxes, click ripples, and a floating **Stop** button.
- **Smart Hybrid Set-of-Mark Vision (`smart` default)** — Combines compact DOM + **on-demand 960px Set-of-Mark (`[id]`) screenshots** ONLY on new pages, modals, errors, or explicit `see_screen()` calls, while using ~24-token Delta DOM on routine steps. Switch freely between `Smart Hybrid`, `Text DOM Only`, and `Always Vision`.
- **SPA Search-Modal & Input Reliability** — Detects click-to-open-modal triggers (like Digikala's search bar), automatically switches focus to the real `<input>`, verifies editability, performs fast animated typing with native setters + `InputEvent`, and robustly submits with `Enter` / `requestSubmit`.
- **5-Layer Ultra-Low-Token Engine**
  1. **Symbolic DOM Compression** (`L`=link, `B`=button, `I(type)`=input, `T`=textarea, `S`=select) with duplicate-link removal and password masking (`***`).
  2. **Delta DOM Diffing** — On step 2+ of the same page, sends *only* `ADDED`, `CHANGED`, and `REMOVED` elements (falling back to a full snapshot on navigation or >35% churn).
  3. **Multi-Action Batching** — Executes up to 4 safe, non-navigating actions in a single LLM turn (e.g., fill email + password + click Sign In = 1 API call instead of 3).
  4. **Goal-Relevance Scoring** — Boosts interactive elements whose label, placeholder, name, or URL matches your goal so important buttons on massive pages are never truncated.
  5. **Prompt Caching & Zero-Vision Default** — Uses Anthropic ephemeral prompt caching on the compact system prompt; screenshot/Vision mode is optional and off by default.
- **SPA-Resilient Execution** — Uses React/Vue/Angular native prototype setters for controlled inputs and automatically re-matches elements by fingerprint if a SPA re-render detaches a cached DOM node.
- **Interactive Q&A (`ask_user`)** — Whenever a workflow needs personal info, confirmation, or CAPTCHA completion, CursorPilot pauses, asks you in the Side Panel, remembers your answers compactly in `USER_REPLIES`, and resumes seamlessly.
- **Bring Any Model** — Built-in support for **Google Gemini**, **OpenAI**, **Anthropic Claude**, any **OpenAI-compatible endpoint** (OpenRouter, Groq, DeepSeek, Ollama, LM Studio), and a **Local Agent Bridge** for coding agents.
- **Claude-Inspired Bilingual UI (EN + FA RTL)** — Warm charcoal Side Panel with bundled **Vazirmatn** variable WOFF2 font, proper `unicode-bidi` mixed-direction handling, custom toggle switches, and zero external runtime dependencies.
- **Privacy First** — Zero backend servers, zero telemetry, zero ads. API keys stay strictly in `chrome.storage.local` and password inputs are always masked as `***`.

---

## Comparison

| Feature | CursorPilot v1.3 | Claude in Chrome | Vision-Only Agents |
| :--- | :---: | :---: | :---: |
| **Open Source & Free** | ✅ MIT | ❌ Paid Plan | ⚠️ Varies |
| **Animated On-Page Cursor** | ✅ | ✅ | ❌ Often Hidden |
| **Bring Your Own API Key** | ✅ Gemini / OpenAI / Claude / Custom | ❌ | ⚠️ Usually Single |
| **Local Models (Ollama / LM Studio)** | ✅ | ❌ | ❌ |
| **Symbolic DOM + Delta Diffing** | ✅ (~24–834 tok) | Closed | ❌ (~1,500–4,000+ tok/img) |
| **Multi-Action Batching** | ✅ Up to 4 / turn | Closed | ❌ |
| **Local Agent Bridge (CLI/HTTP)** | ✅ Built-in | ❌ | ❌ |
| **Bilingual English + Persian (RTL)** | ✅ Native Vazirmatn | ❌ | ❌ |
| **Zero npm Dependencies** | ✅ | N/A | ❌ |

---

## How It Works

```mermaid
flowchart LR
    U["User Prompt\n(Side Panel)"] --> BG["Background Worker\n(Delta Diff + Batching)"]
    BG <--> CS["Content Script\n(Shadow DOM Cursor + DOM Engine)"]
    CS --> PAGE["Active Webpage"]
    BG -->|"Compact / Delta Snapshot\n(Low Tokens)"| LLM["Gemini / OpenAI / Claude\nOpenRouter / Ollama"]
    BG <-->|"Optional HTTP Bridge\n127.0.0.1:49321"| CLI["Local Agent Bridge\n(bridge/server.mjs)"]
    LLM -->|"Single or Batched JSON\n+ ask_user / done"| BG
```

---

## Quick Start (30 Seconds)

### 1. Install the Chrome Extension
1. Clone or download the latest ZIP from [GitHub Releases](https://github.com/MohammadBidkhori/CursorPilot/releases).
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `extension/` folder.
5. Click the **CursorPilot** icon in the toolbar to open the Side Panel.

### 2. Connect an AI Provider (Recommended)
1. Click the **Settings (⚙️)** icon inside the Side Panel.
2. Choose your provider:
   - **Google Gemini API** (fast & cheap — default `gemini-2.5-flash`)
   - **OpenAI API** (default `gpt-4o-mini`)
   - **Anthropic Claude API** (default `claude-3-5-haiku-latest`, with prompt caching enabled)
   - **OpenAI-Compatible** (OpenRouter, Ollama `http://localhost:11434/v1`, LM Studio, etc.)
3. Paste your API key, keep **Vision / Screenshot Mode** *off* for minimum token cost, and click **Save Settings**.

### 3. Optional: Local Agent Bridge (Control via Terminal / Coding Agents)
Run the zero-dependency local HTTP bridge:

```bash
node bridge/server.mjs
```

Control the active Chrome tab directly using the CLI:

```bash
# Check connection & active tab
node bridge/cli.mjs status
node bridge/cli.mjs state

# Wait until the user sends a task from the Side Panel
node bridge/cli.mjs wait-task

# Extract ultra-low-token page snapshot
node bridge/cli.mjs snapshot

# Move the animated AI cursor and click/type
node bridge/cli.mjs act '{"action":"click","id":3,"thought":"Opening search"}'

# Send completion message to the Side Panel
node bridge/cli.mjs reply "Done!"
```

---

## Project Structure

```text
CursorPilot/
├── extension/
│   ├── manifest.json          # Chrome Manifest V3 (v1.3.0, min Chrome 116)
│   ├── background.js          # Service worker: Delta diff loop, batching, Bridge polling
│   ├── content.js             # Shadow DOM cursor overlay, goal-scored DOM engine, SPA fallback
│   ├── icons/                 # Generated RGBA PNG icons (16, 32, 48, 128)
│   ├── lib/
│   │   ├── protocol.js        # Symbolic compression, Delta diffing, batched parser
│   │   ├── providers.js       # Gemini, OpenAI, Anthropic (cached), Custom providers
│   │   └── i18n.js            # Bilingual EN / FA translations
│   └── sidepanel/             # Claude-inspired RTL/LTR Side Panel + bundled Vazirmatn font
├── bridge/
│   ├── server.mjs             # Zero-dependency local HTTP bridge (127.0.0.1:49321)
│   └── cli.mjs                # CLI client (status, state, wait-task, snapshot, act, reply)
├── scripts/
│   ├── benchmark-tokens.mjs   # Token efficiency benchmark
│   ├── generate-icons.mjs     # Pure-Node PNG icon generator
│   ├── generate-store-assets.mjs  # Chrome Web Store promo tile generator
│   └── pack-release.mjs       # Release validator & ZIP packager
├── store/
│   ├── STORE_LISTING.md       # Copy-paste Chrome Web Store listing & justifications
│   ├── promo-small-440x280.png
│   └── promo-marquee-1400x560.png
├── docs/privacy.html          # Ready-to-host Privacy Policy (GitHub Pages)
├── tests/                     # node:test unit & integration suite
└── PRIVACY_POLICY.md
```

---

## Development & Verification

Requires **Node.js 22+** (zero external npm packages needed):

```bash
# Run unit & bridge integration tests
node --test tests/protocol.test.mjs tests/providers.test.mjs tests/bridge.test.mjs

# Run token efficiency benchmark
node scripts/benchmark-tokens.mjs

# Build Chrome Web Store upload ZIP (dist/cursorpilot-v1.3.0.zip)
node scripts/pack-release.mjs
```

---

## Security & Privacy

- **Local-only storage**: Preferences and optional API keys stay in `chrome.storage.local`.
- **Automatic password masking**: Input fields with `type="password"` always serialize as `***`.
- **XSS-hardened UI**: Dynamic model/page content is rendered safely via `textContent` (no `innerHTML` injection).
- **No tracking**: Zero analytics, zero ads, zero external servers.

Read the full [Privacy Policy](PRIVACY_POLICY.md).

---

## Contributing

Contributions, bug reports, and feature ideas are welcome! Feel free to open an issue or submit a pull request.

If CursorPilot saves you tokens (or time), **give it a ⭐ on GitHub**!

## License

[MIT](LICENSE) © 2026 [Mohammad Bidkhori](https://github.com/MohammadBidkhori)
