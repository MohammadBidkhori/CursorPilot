# Privacy Policy — CursorPilot

**Last updated:** December 27, 2026

CursorPilot ("the Extension") is designed with privacy and minimal data usage in mind.

## 1. Data Stored Locally
All settings — including your selected AI provider, API key, language preference, and UI options — are stored **exclusively on your device** inside `chrome.storage.local`. CursorPilot does not operate any backend server and does not collect, sell, or share your API keys or personal data.

## 2. Page Content Processing
When you explicitly trigger an inspection or run a task, CursorPilot extracts a compact, low-token summary of visible interactive elements on the active tab (button labels, links, form field placeholders, headings, and short visible text excerpt).
- **Password fields are automatically masked (`***`)** and password values are never read or transmitted.
- Optional screenshots are disabled by default and only captured if you manually enable **Vision / Screenshot Mode**.

## 3. Third-Party AI Providers
CursorPilot sends the compact page summary and your instruction **directly from your browser** to the provider you configure in Settings:
- Google Gemini API (`generativelanguage.googleapis.com`)
- OpenAI API (`api.openai.com`)
- Anthropic Claude API (`api.anthropic.com`)
- Your own custom OpenAI-compatible endpoint or local bridge (`127.0.0.1`)

Please review the privacy policy of the AI provider you choose to use.

## 4. Analytics & Tracking
CursorPilot contains **zero analytics, zero telemetry, zero ads, and zero third-party tracking scripts**.

## 5. Contact
For questions about this privacy policy, please contact the developer via the extension's Chrome Web Store support page.

---

# سیاست حریم خصوصی — CursorPilot

**آخرین به‌روزرسانی:** ۲۷ دسامبر ۲۰۲۶

- **ذخیره‌سازی محلی:** تمام تنظیمات و کلیدهای API شما فقط روی دستگاه خودتان (`chrome.storage.local`) ذخیره می‌شوند.
- **مخفی‌سازی رمز عبور:** مقادیر فیلدهای رمز عبور به‌صورت خودکار با `***` جایگزین می‌شوند و هرگز ارسال نمی‌شوند.
- **بدون سرور واسط و بدون ردیابی:** درخواست‌ها مستقیماً از مرورگر شما به سرویس‌دهنده هوش مصنوعی انتخابی خودتان (Gemini، OpenAI، Claude، یا سرور محلی خودتان) ارسال می‌شوند. هیچ ابزار آنالیتیکس یا تبلیغاتی در افزونه وجود ندارد.
