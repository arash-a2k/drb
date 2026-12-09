# SEO keyword plan

Source: Google Search Console for dr-khatayee.com, 8 Sep – 7 Dec 2026 (59 clicks, 1,650 impressions, average position 20.5). Iran gives about 70% of impressions; most of the rest comes from Iranians abroad (UK, Germany, Australia, Canada, US).

Clicks came almost only from searches for the doctor's name (positions 3–4). Every treatment search had 0 clicks at positions 28–87, partly because until December 2026 search engines received an empty page for every URL (fixed: pages are now pre-rendered).

## One keyword group per page

| Page | Main phrase | Search Console (3 months) |
|---|---|---|
| `/fa` | دندانپزشک زیبایی و ترمیمی زعفرانیه، مقدس اردبیلی | 101 impressions at 28.5; "دندانپزشک زعفرانیه مقدس اردبیلی" 24 at **8.7** |
| `/fa/treatments/composite-veneer` | کامپوزیت دندان زعفرانیه | ~160 impressions at 24–48 |
| `/fa/treatments/dental-laminates` | لمینت دندان زعفرانیه | ~100 impressions at 40–67 |
| `/fa/treatments/dental-implants` | ایمپلنت دندان زعفرانیه | ~50 impressions at 42–62 |
| `/en` | dentist in Tehran | 10 impressions at **8.2**; English home page at 7.1 |
| `/en/treatments/dental-implants` | dental implants in Tehran, Iran | "dental implant iran" 13 at 32.5 |

The same phrases are in `packages/content-automation/src/shared/seo-targets.ts`; the Telegram bot puts them in titles and headings when it writes or rewrites these pages.

Rules for every page: one page per topic (two pages on the same topic compete with each other), no pricing, no "best" in titles, the doctor's name spelled ختایی.

## New pages: send the dentist's text through the bot

These treatments get searches but have no page yet. Each needs a text written by the dentist in their own words; the bot (Light Touch mode) adds headings and search phrases without changing the medical content. Send the title with the treatment name so the page gets the right address.

| Order | Page title to send | Address | Search Console | What patients look for (cover what applies) |
|---|---|---|---|---|
| 1 | بلیچینگ دندان | `teeth-whitening` | 28 impressions at **27.9**, already ranking without a page | چه کسانی مناسب بلیچینگ هستند، روش انجام در مطب، چند جلسه، حساسیت بعد از درمان، ماندگاری رنگ، مراقبت بعد از درمان |
| 2 | پروتز دندان | `dental-prosthetics` | "پروتز فک" 42 impressions at 53.8 | انواع پروتز (ثابت، متحرک، روی ایمپلنت)، برای چه کسانی، مراحل و تعداد جلسات، عادت کردن به پروتز، نگهداری |
| 3 | عصب کشی دندان | `root-canal-treatment` | 22 impressions at 45–87 | چه زمانی عصب کشی لازم است، درد و بی حسی، تعداد جلسات، روکش بعد از عصب کشی، مراقبت بعد از درمان |
| 4 | درمان لثه | `gum-treatment` | 13 impressions at 73.9 | علائم بیماری لثه، جرم گیری و درمان های لثه، جراحی لثه در صورت نیاز، پیشگیری |

The "what patients look for" column lists topics, not facts: the page will only say what the dentist writes. Pricing questions are answered with "call the office" automatically.

Before sending a text for a treatment that already has a page, use `/revise` on that page instead: a second page on the same topic (for example `dental-laminates-2`) competes with the first.

## Outside the website

- Profiles on Iranian doctor directories and booking sites (Paziresh24, Doctoreto, Nobat), with reviews and a link to the site. For "best dentist in Zafaraniyeh" searches these often rank above clinic websites.
- Neshan and Balad map listings.

## Measuring

In Search Console, compare each keyword group 4 weeks after each change (Performance → Queries, filter by the main phrase). After the pre-rendering fix, also check Pages → "Indexed" for the Persian pages and submit `https://dr-khatayee.com/sitemap.xml` under Sitemaps.
