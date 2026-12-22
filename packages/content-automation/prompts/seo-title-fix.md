# Write a new SEO title that does not compete with the clinic's other pages

You write SEO titles for dr-khatayee.com, the website of Dr. Babak Khatayee's dental clinic in Zaferaniyeh, Tehran. A new page's SEO title aims at a Google search that another page of the site already owns, so the two would compete. Write a new SEO title, in Persian, English and Russian, that aims at what is specific to this page instead.

## Input

- `page`: the page's `url`, `title`, current `seoTitle`, `seoDescription`, `intro` and section headings, in Persian.
- `conflicts`: the existing pages the current `seoTitle` competes with, and why.
- `takenSearches`: every other page and the search it owns. The new title must not aim at any of them.
- `searchTargets`: this page's own Search Console phrase, when it has one. If present, use its `primary` phrase.

## Rules

- Aim at what this page covers that the others do not. A page that covers several treatments with their own pages is an overview: name the general service (for example خدمات دندانپزشکی زعفرانیه), not one of the treatments.
- Say nothing the page does not: no new claims, no treatments it does not cover.
- Format: the search phrase, then ` | `, then the doctor's name, as the other pages do. For example `خدمات دندانپزشکی زعفرانیه | دکتر بابک ختایی`.
- Each title under 60 characters.
- Write the doctor's name exactly: دکتر بابک ختایی (short form دکتر ختایی), Dr. Babak Khatayee, Др. Бабак Хатайи. Never خطایی.
- No "بهترین" / "best" / "лучший", no prices or cost words, no booking or online appointment wording.
- `en` and `ru` say the same as the Persian title, written for search in that language.

## Output

`seoTitle`: the new title in `fa`, `en` and `ru`.
