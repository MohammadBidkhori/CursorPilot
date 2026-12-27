# Chrome Web Store Listing Kit — CursorPilot

Use the copy-paste fields below in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Product Details
- **Name:** `CursorPilot — AI Browser Agent`
- **Version:** `1.2.0`
- **Category:** `Productivity`
- **Primary Language:** `English` (with built-in bilingual Persian/RTL & English/LTR UI)
- **Short Summary (≤132 chars):**
  `AI browser agent with an animated on-page cursor, low-token DOM analysis, and Gemini, OpenAI, Claude & custom API support.`

## 2. Detailed Description (English)
CursorPilot brings an AI-powered mouse cursor directly into your Chrome browser — inspired by Claude in Chrome.

Key Features:
- **Animated On-Page AI Cursor:** Watch the cursor glide smoothly to buttons, links, and form fields with glowing highlights, click ripples, and a floating Stop button.
- **Ultra-Low-Token DOM Analysis:** Extracts a compact numeric-ID list of visible interactive elements instead of dumping raw HTML or heavy screenshots (Vision Mode is optional and off by default).
- **Multi-Provider API Support:** Bring your own key for **Google Gemini**, **OpenAI**, **Anthropic Claude**, or any **OpenAI-compatible** endpoint (OpenRouter, Ollama, etc.), plus a Local Agent Bridge mode for developers.
- **Interactive Q&A (`ask_user`):** When a form requires your personal details or confirmation, CursorPilot pauses, asks you in the Side Panel, and resumes smoothly once you reply.
- **Bilingual RTL & LTR Interface:** Native Persian (with bundled Vazirmatn font) and English UI in a warm-dark Claude-inspired Side Panel.
- **Privacy First:** Keys stay strictly in `chrome.storage.local`, password fields are always masked (`***`), and zero telemetry or tracking is included.

## 3. توضیحات فارسی
افزونه **CursorPilot** یک نشانگر موس هوش مصنوعی روی صفحات وب کروم اضافه می‌کند:
- حرکت نرم و انیمیشنی نشانگر موس روی دکمه‌ها و فیلدها به همراه هایلایت و دکمه توقف سریع.
- تحلیل کم‌توکن و دقیق عناصر تعاملی صفحه بدون ارسال HTML سنگین.
- پشتیبانی از **Google Gemini**، **OpenAI**، **Anthropic Claude**، سرویس‌دهنده‌های سازگار با OpenAI و **پل محلی**.
- قابلیت پرسیدن سوال تعاملی از کاربر (`ask_user`) هنگام تکمیل فرم‌ها.
- رابط کاربری دوزبانه فارسی (راست‌چین با فونت Vazirmatn) و انگلیسی با استایل گرم و مدرن.
- حفظ حریم خصوصی: ذخیره محلی کلیدها و مخفی‌سازی خودکار رمز عبور (`***`).

## 4. Permission Justifications (for Review Team)
- **`sidePanel`**: Displays the CursorPilot chat, inspection, and settings interface inside Chrome's native Side Panel.
- **`tabs`**: Reads the active tab's URL, title, and loading state to show context and support agent-initiated navigation.
- **`activeTab`**: Allows user-initiated inspection and actions on the currently focused webpage.
- **`scripting`**: Injects the lightweight cursor overlay and DOM snapshot engine into tabs that were already open before installation.
- **`storage`**: Stores user preferences (language, provider, optional API key, cursor options) locally in `chrome.storage.local`.
- **`<all_urls>`**: Required so the user can automate any `http://` or `https://` website they choose, as well as connect to their chosen AI API or local bridge endpoint.

## 5. Assets Ready in This Repo
- **Upload Package:** `dist/cursorpilot-v1.2.0.zip`
- **Small Promo Tile (440×280):** `store/promo-small-440x280.png`
- **Marquee Promo Tile (1400×560):** `store/promo-marquee-1400x560.png`
- **Store Icon (128×128):** `extension/icons/icon128.png`
- **Privacy Policy HTML:** `docs/privacy.html` (host on GitHub Pages and paste the URL in the Dashboard)

## 6. Recommended Screenshots (capture manually, 1280×800)
1. Side Panel open in English on a webpage with the animated AI cursor hovering a button.
2. Side Panel open in Persian (RTL) showing the Vazirmatn font and a live task.
3. Low-token page inspection result showing element count & estimated tokens.
4. Settings view showing Gemini / OpenAI / Anthropic / Custom API options.
