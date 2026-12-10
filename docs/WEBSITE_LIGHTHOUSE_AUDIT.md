# Local Lighthouse audit — 7 December 2026

The site was served from `site/` on localhost and audited with Lighthouse 12.8.2 in headless Chrome. Mobile used Lighthouse's default emulation; desktop used its desktop preset. These are single lab runs, not production field data or a guarantee for every device.

| Page and mode | Performance before → after | LCP before → after | Transfer before → after | Accessibility / Best practices / SEO after |
| --- | ---: | ---: | ---: | ---: |
| Home, mobile | 92 → 100 | 3.0 s → 1.8 s | 505 KiB → 151 KiB | 100 / 100 / 100 |
| Home, desktop | 100 → 100 | 0.8 s → 0.6 s | 5,507 KiB → 5,001 KiB | 100 / 100 / 100 |
| Seat-alert article, mobile | 86 → 99 | 4.2 s → 2.1 s | 1,086 KiB → 322 KiB | 100 / 100 / 100 |

CLS was 0 in every run. The desktop video still accounts for most of the desktop transfer (~4.7 MB for the 1080p file); it is deferred until after page load and an idle window, plays once, and does not load on mobile, reduced-motion, low-memory, data-saver, or slow-network views.

Changes made after the baseline: responsive WebP mobile scene images, smaller transparent wordmark, display-sized WebP screenshot previews with links to the original full-resolution images, and reuse of the mobile scene image for inner-page backgrounds.

The localhost Python server does not set a long cache policy or compress text, so Lighthouse's cache and text-compression findings do not describe the intended production host. After deployment, verify the actual host's caching, compression, and byte-range support and check field Core Web Vitals in Search Console/PageSpeed Insights.
