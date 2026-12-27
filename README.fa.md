<div align="center" dir="rtl">

<img src="store/promo-marquee-1400x560.png" alt="بنر CursorPilot" width="100%" />

# CursorPilot

**افزونه متن‌باز و فوق‌کم‌توکن کروم با نشانگر موس هوش مصنوعی روی صفحه**

*جایگزین متن‌باز و BYOK الهام‌گرفته از Claude in Chrome — با پشتیبانی از Gemini، OpenAI، Anthropic Claude، OpenRouter، Ollama و پل محلی (Local Agent Bridge).*

[![CI](https://github.com/MohammadBidkhori/CursorPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/MohammadBidkhori/CursorPilot/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.3.0-d97757?style=flat-square)](https://github.com/MohammadBidkhori/CursorPilot/releases)
[![Chrome MV3](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](extension/manifest.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b?style=flat-square)](LICENSE)

**[English README](README.md)** · **[سیاست حریم خصوصی](PRIVACY_POLICY.md)** · **[راهنمای Chrome Web Store](store/STORE_LISTING.md)** · **[دانلود نسخه انتشار](https://github.com/MohammadBidkhori/CursorPilot/releases)**

</div>

---

<div dir="rtl">

## چرا CursorPilot؟

بیشتر ایجنت‌های مرورگر با ارسال HTML خام یا اسکرین‌شات‌های سنگین در هر مرحله، **هزاران توکن** هدر می‌دهند.

**CursorPilot v1.3** با ترکیب ۵ تکنیک بهینه‌سازی، مصرف توکن را تا **۶۵.۸٪ نسبت به اسنپ‌شات JSON کامل DOM** و در مراحل بعدی تا **۹۷.۱٪ نسبت به اسنپ‌شات فشرده کامل** کاهش می‌دهد؛ آن هم در کنار یک **نشانگر موس هوش مصنوعی انیمیشنی** روی صفحه:

1. **فشرده‌سازی نمادین DOM** (`L`=لینک، `B`=دکمه، `I(type)`=ورودی، `T`=textarea، `S`=select) + حذف لینک‌های تکراری و مخفی‌سازی خودکار رمز عبور (`***`).
2. **Delta DOM Diffing**: در مراحل ۲ به بعد روی همان صفحه، فقط عناصر `ADDED`، `CHANGED` و `REMOVED` ارسال می‌شوند.
3. **اجرای دسته‌ای اکشن‌ها (Multi-Action Batching)**: امکان اجرای همزمان تا ۴ اکشن مستقل در یک نوبت API (مثلاً پر کردن ایمیل + رمز + کلیک ورود در یک درخواست!).
4. **امتیازدهی مرتبط با هدف (Goal-Relevance Scoring)**: اولویت‌دهی به عناصری که با دستور کاربر مرتبط هستند.
5. **Prompt Caching و حالت متنی پیش‌فرض**: فعال‌سازی کش پرامپت سیستم در Anthropic و خاموش بودن پیش‌فرض اسکرین‌شات.

### بنچمارک مصرف توکن

خروجی اسکریپت `node scripts/benchmark-tokens.mjs` روی سناریوهای آزمایشی (فرضی با فرمول تخمینی `Math.ceil(chars / 4)`):

</div>

| Page Type | Elements | JSON DOM | CursorPilot v1.3 Compact | Step-2 Delta | Savings vs JSON | Delta Savings |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| Login / Auth Form | 8 | ~267 | **~102** | **~24** | **61.8%** | **76.5%** |
| E-Commerce Product Page | 45 | ~1,255 | **~446** | **~24** | **64.5%** | **94.6%** |
| Large Portal / Docs Page | 90 | ~2,436 | **~834** | **~24** | **65.8%** | **97.1%** |

<div dir="rtl">

## امکانات کلیدی

- **نشانگر موس زنده و واقعی (Shadow DOM)**: حرکت منحنی **Bézier** همراه با ردپای محوشونده، هاله درخشان، انیمیشن نفس‌کشیدن هنگام فکر کردن، افکت فشرده‌شدن کلیک و دکمه توقف سریع.
- **ترکیبی هوشمند Set-of-Mark (`smart`)**: ارسال اسکرین‌شات فشرده `960px` با شماره‌های `[id]` فقط روی صفحات جدید، مودال‌ها، خطاها یا اکشن `see_screen()` و استفاده از Delta متنی (~24 توکن) در مراحل معمولی.
- **سازگار با مودال‌های جستجوی SPA (مثل دیجی‌کالا)**: کلیک خودکار روی تریگر جستجو، انتقال فوکوس به `<input>` واقعی، بررسی قابل‌ویرایش بودن، تایپ انیمیشنی با `InputEvent` و ارسال دقیق `Enter`.
- **مقاوم در برابر SPA (React / Vue / Next.js)**: استفاده از native value setter و یافتن مجدد عنصر بر اساس fingerprint در صورت re-render شدن صفحه.
- **سوال تعاملی از کاربر (`ask_user`)**: هرجا فرم به اطلاعات شخصی یا تأیید نیاز داشت، می‌پرسد و پس از پاسخ شما ادامه می‌دهد.
- **پشتیبانی از همه مدل‌ها**: Gemini، OpenAI، Anthropic Claude، سرویس‌دهنده‌های سازگار با OpenAI (مثل OpenRouter و Ollama) و پل محلی.
- **رابط کاربری دوزبانه با فونت فارسی Vazirmatn**: چیدمان دقیق RTL با استایل گرم و مدرن الهام‌گرفته از Claude.
- **حریم خصوصی کامل**: صفر سرور واسط، صفر ردیابی، ذخیره کلیدها فقط در `chrome.storage.local` و مخفی‌سازی خودکار رمز عبور.

## نصب سریع در کروم

1. مخزن را دانلود یا کلون کنید (یا فایل ZIP را از [Releases](https://github.com/MohammadBidkhori/CursorPilot/releases) بگیرید).
2. در کروم به `chrome://extensions` بروید و **Developer mode** را روشن کنید.
3. روی **Load unpacked** بزنید و پوشه `extension/` را انتخاب کنید.
4. از بخش **تنظیمات** افزونه، کلید API سرویس‌دهنده دلخواه خود را وارد کنید (یا سرور پل محلی را با `node bridge/server.mjs` اجرا کنید).

## اجرای تست‌ها و ساخت بسته انتشار

```bash
node --test tests/protocol.test.mjs tests/providers.test.mjs tests/bridge.test.mjs
node scripts/benchmark-tokens.mjs
node scripts/pack-release.mjs
```

## مجوز

منتشرشده تحت مجوز [MIT](LICENSE) © 2026 محمد بیدخوری.

</div>
