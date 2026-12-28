---
name: seo-aeo-geo-audit
description: >-
  Use when asked to audit, re-audit or compare a website's visibility in Google
  search (SEO), in answer engines and featured snippets (AEO), and in generative
  AI search such as ChatGPT, Perplexity, Gemini, Grok and Google AI Overviews
  (GEO), including local / Google Business Profile visibility, structured data,
  AI crawler access and llms.txt, question coverage, and competitor benchmarks.
  Produces a scored client-ready HTML/PDF report with an executive summary,
  scorecard, ranked findings with evidence and fixes, quick wins, and a
  30/60/90-day plan in the client's own brand colors.
---

# SEO, AEO & GEO Audit

A repeatable, read-only audit of how a website performs in three kinds of search:

- **SEO**: classic Google search: crawl and indexation, speed, on-page, structured data, local and language signals.
- **AEO** (Answer Engine Optimization): featured snippets, People Also Ask, voice and AI answers that quote a direct answer.
- **GEO** (Generative Engine Optimization): being found, understood and cited by ChatGPT, Perplexity, Gemini, Grok, Copilot and Google AI Overviews.

The output is a client-ready report: scores out of 100 per pillar, every finding backed by a live check with its URL, ranked fixes, and a plan. Audits are **read-only**: never change the site, DNS, hosting, Search Console, analytics or listings while auditing.

## 1. Inputs to gather first

Collect what is available; do not block on missing private access. A public-only audit is valid.

| Input                                                                                    | Why                                                                                       | If missing                                                      |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Domain / URL(s) to audit                                                                 | Scope                                                                                     | Ask for it                                                      |
| Business model and audience (e.g. real estate agency, hotel, restaurant, SaaS, law firm) | Chooses the buyer-question map, schema types and local checks                             | Infer from the site and say so                                  |
| Target markets, cities/areas and languages                                               | International and local checks, prompt language                                           | Infer from the site's languages                                 |
| Client's brand: logo, brand colors, fonts                                                | Report styling                                                                            | Take colors from the site's CSS and logo; keep contrast ≥ 4.5:1 |
| Report language and recipient                                                            | Write the report in the client's language                                                 | Use the site's main language                                    |
| Google Search Console, GA4, Google Business Profile access                               | Index coverage, queries, clicks, field Core Web Vitals, GBP data                          | Public checks only; mark these items "not measured"             |
| CMS / hosting platform                                                                   | Realistic fix snippets (WordPress/Rank Math/Yoast, static, Next.js, hosted site builders) | Detect from headers and HTML                                    |
| Known competitors (2–4)                                                                  | Benchmark                                                                                 | Pick competitors that appear for the category searches          |
| Previous audit of the same site                                                          | Before/after comparison                                                                   | Treat this run as the baseline                                  |

Record the collection date and time with the time zone.

## 2. Workflow

1. **Scope and baseline.** List the URLs from the sitemap(s); note how many exist and how many will be checked in depth (all of them for small sites; for large sites all templates plus a sample of listings/products/posts, and say how many).
2. **Collect live evidence** (section 3). Save raw responses so a re-run can compare.
3. **Run the four-pillar checklist** (section 4), plus trust and optional competitor benchmark.
4. **Score** each pillar with the fixed rubric (section 5). Never score an item that could not be measured; leave it out and do not estimate it.
5. **Write findings** with evidence, severity, impact, effort and a concrete fix (section 6).
6. **Prioritize**: quick wins, impact-vs-effort matrix, full action list, 30/60/90-day plan (section 6).
7. **Prepare ready-to-paste drafts**: suggested titles/meta descriptions/H1, FAQ text, JSON-LD, llms.txt, robots.txt or redirect snippets.
8. **Build the client deliverable** (section 7), check it page by page, and hand it to the requester for review. Never send it to the client directly unless the requester explicitly says so.

## 3. Live verification checks

Measure, don't guess. Every claim in the report must come from a check run on the audit date. If a check fails or cannot run, write "not measured" rather than a value.

### 3.1 Host, protocol and status variants

```bash
UA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36"
for u in https://example.com/ https://www.example.com/ http://example.com/ http://www.example.com/ \
         https://example.com/index.html https://example.com/this-page-does-not-exist-404 \
         https://example.com/robots.txt https://example.com/sitemap.xml https://example.com/sitemap_index.xml \
         https://example.com/llms.txt https://example.com/llms-full.txt; do
  printf '%s | ' "$u"; curl -sS -m 30 -A "$UA" -o /dev/null -w '%{http_code} -> %{redirect_url}\n' "$u"
done
curl -sSI -A "$UA" https://example.com/ | grep -i -E '^(server|strict-transport|content-security|x-frame|x-content-type|referrer-policy|permissions-policy|content-encoding|cache-control|x-robots-tag|last-modified)'
```
Check: HTTPS served; http and www/apex variants redirect in one hop to the canonical https host (watch for redirects that land on `http://`); a missing URL returns a real 404 (not a soft 200); security headers; compression and caching.

### 3.2 robots.txt, sitemaps, llms.txt

```bash
curl -sS -A "$UA" https://example.com/robots.txt
curl -sS -A "$UA" https://example.com/sitemap.xml | grep -o '<loc>[^<]*</loc>' | sed 's/<[^>]*>//g' > urls.txt
wc -l urls.txt
curl -sS -o llms.txt -w '%{http_code}\n' -A "$UA" https://example.com/llms.txt
```
Check: robots.txt exists and declares the sitemap; no important paths (CSS, JS, images, content) are disallowed; sitemap URLs return 200, are canonical and indexable; note lastmod if present. If the sitemap is an index, expand the child sitemaps.

### 3.3 Per-page on-page extraction

For each URL in scope, fetch the raw HTML and extract: HTTP status, `<title>` and length, meta description and length, `<link rel=canonical>`, meta robots / X-Robots-Tag, `<html lang>`, hreflang links, H1 count and text, H2/H3 list, image count and images with missing/generic alt or missing width/height, Open Graph / Twitter tags, JSON-LD blocks and their `@type`s (and whether each parses), word count, internal links, visible FAQ blocks, phone (`tel:`), WhatsApp links, address, map embed, social profile links, legal links (privacy/terms), analytics tags (GA4/GTM/pixels), and placeholder text left in the copy (e.g. `[...]`, "lorem ipsum", "TBD").

A small parser (Python `html.parser`, BeautifulSoup, or a headless browser for JavaScript-rendered sites) is enough. For JS-rendered sites, compare raw HTML with the rendered DOM: content and schema that appear only after JavaScript runs may not be read reliably by crawlers.

Thresholds used in the reports: title 30–60 characters; meta description 70–160 characters; exactly one H1 per page; titles and descriptions unique across pages.

### 3.4 Speed and Core Web Vitals

```bash
npx lighthouse https://example.com/ --quiet --output=json --output-path=lh_home_mobile.json --form-factor=mobile --chrome-flags="--headless=new"
npx lighthouse https://example.com/ --quiet --output=json --output-path=lh_home_desktop.json --preset=desktop --chrome-flags="--headless=new"
```
Test the homepage and one representative template (listing, product, service page), mobile and desktop. Record Performance, Accessibility, Best Practices, SEO scores, LCP, CLS, TBT/INP, total page weight, request count and image weight. Targets: LCP < 2.5 s, CLS < 0.1, INP < 200 ms, Lighthouse Performance 90+. Lighthouse is lab data; field Core Web Vitals come only from Search Console / CrUX. If a surprising result appears, re-run it (2–3 times) before reporting it, and say it was confirmed.

### 3.5 Structured data

```bash
curl -sS -A "$UA" https://example.com/ | python3 -c "import sys,re,json;[print(json.dumps(json.loads(b),ensure_ascii=False)[:1500]) for b in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>',sys.stdin.read(),re.S)]"
```
Check: an entity type suited to the business on the homepage (Organization, LocalBusiness, RealEstateAgent, Hotel, LodgingBusiness, Restaurant, LegalService, SoftwareApplication…); recommended entity fields (name, url, logo as a real logo file, description, address, telephone, opening hours, geo, areaServed, sameAs social profiles, stable @id); template schema (Product/Offer, RealEstateListing, Article with author, BreadcrumbList, Event); FAQPage only where a visible FAQ exists; no parse errors; no contradictions between schema and visible text. Validate with Google's Rich Results Test or the Schema Markup Validator when available.

### 3.6 AI and search crawler access

Send the homepage with each crawler's user agent and compare with robots.txt rules:

```bash
while IFS='|' read n ua; do printf '%s | ' "$n"; curl -sS -m 30 -A "$ua" -o /dev/null -w '%{http_code}\n' https://example.com/; done <<'B'
GPTBot|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)
OAI-SearchBot|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot
ChatGPT-User|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot
ClaudeBot|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)
Claude-User|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)
PerplexityBot|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)
Perplexity-User|Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)
Google-Extended|Mozilla/5.0 (compatible; Google-Extended)
CCBot|CCBot/2.0 (https://commoncrawl.org/faq/)
Applebot|Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)
Googlebot|Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)
bingbot|Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)
B
```
A 403/challenge from a firewall or CDN bot protection counts as blocked even if robots.txt allows the bot. User-agent tests are indicative only: real crawlers are also verified by IP. Distinguish training crawlers (GPTBot, Google-Extended, CCBot, ClaudeBot) from live search/answer crawlers (OAI-SearchBot, ChatGPT-User, PerplexityBot, Perplexity-User), and explain the difference to the client.

### 3.7 AI answer spot test and search index

Run 6–10 prompts with the web-search or AI-answer tool available, in the client's languages, and record the prompt, the tool used, the date, and what came back:

- **Brand**: "<brand> <city>", "<domain>"
- **Facts**: a specific question about the business (prices, capacity, hours, services, policies)
- **Category**: "best <service> in <city>", "<product type> in <area> for <need>", in each target language
- **Questions**: 2–3 questions from the question map (section 4.3)

For each, mark: **Correct** (the site is cited with accurate facts), **Cited but wrong/stale** (cited with outdated or incorrect facts), **Third-party only** (the business appears only through OTAs, directories or clones), or **Absent** (competitors are cited instead). Note which competitors and third-party sites are cited. Check whether search results show stale pages (old titles, retired URLs) and whether those URLs now redirect. Spot tests are samples, not a ranking study; say which tool was used and never claim results from ChatGPT, Perplexity or AI Overviews unless they were actually queried.

### 3.8 Local, trust and email (passive)

- Google Business Profile: exists? name, category, address, phone, hours, website link, rating and review count consistent with the site (look it up publicly; owner access only if provided).
- NAP consistency across the site, schema, GBP, social profiles and major directories/OTAs/marketplaces.
- About page, team/author pages, reviews/testimonials, legal pages linked in the footer.
- Passive DNS checks only: SPF, DMARC (`dig +short TXT example.com`, `dig +short TXT _dmarc.example.com`).

### 3.9 Private data (only if access is provided)

Search Console: indexed vs submitted URLs, top queries and pages, impressions, clicks, CTR, positions, field Core Web Vitals. GA4: organic sessions, landing pages, conversions. Use read-only access and never change settings.

## 4. Audit checklist

### 4.1 Pillar SEO: Technical, on-page, schema, local, international

**Crawl and indexation**

- HTTPS everywhere; http, www and index.html variants redirect in one hop to the canonical URL
- robots.txt present, sensible, declares the sitemap
- XML sitemap present, only canonical 200 URLs, lastmod where possible
- All in-scope pages return 200; no broken internal links; real 404 page with navigation
- Self-referencing canonicals; no accidental noindex; no duplicate indexable URLs (parameters, trailing slash, copies)
- No directory listings; no private pages (guest guides, staging, internal docs) indexable or exposing secrets such as passwords or access codes

**Performance**

- Mobile and desktop Lighthouse; LCP, CLS, TBT; page weight and request count; image formats (WebP/AVIF), sizing, lazy loading, preload of the LCP image; unused JavaScript; third-party scripts; caching

**On-page and content**

- Titles 30–60 characters, unique, descriptive, include offer + place/topic + brand
- Meta descriptions 70–160 characters, unique
- Exactly one H1 per page that states what the page offers and where
- Logical H2/H3 structure; descriptive headings
- Image alt text descriptive (not empty, file names or "image"); width/height set
- Open Graph / Twitter cards with a proper share image
- Enough substantive content per page; no placeholder or unfinished text; no thin one-page sites missing pages for key services/products
- Internal linking to key pages

**Structured data**

- Entity schema with complete fields and sameAs; template schema for listings/products/articles; BreadcrumbList; FAQPage where FAQs are visible; valid JSON-LD

**Local / NAP**

- Name, address, phone shown consistently (footer, contact page, schema)
- Map / Google Business Profile link; WhatsApp
- GBP consistency; local landing pages for served areas where relevant

**International / multilingual**

- `html lang` matches the page language and URL folder
- hreflang present, reciprocal, absolute URLs, targets return 200, x-default set
- Each language has its own crawlable URL (not a JavaScript-only switch on one URL) with translated titles, descriptions and content
- Canonicals agree with hreflang; legal pages exist or are correctly linked in each language

**Trust, security and measurement** (reported as findings, scored inside the areas above where relevant)

- Privacy policy / terms linked; About and team; reviews
- Security headers; SPF / DMARC
- GA4 / GTM or other measurement present

### 4.2 Pillar AEO: Answer engines

- **Question map**: list 8–25 real questions the audience asks before buying (from audience intent, Search Console queries if available, People Also Ask, and common questions in the sector). For each: stage (what is this / how do I do it / how do I choose / is it worth it / compare), coverage (**Covered** = dedicated page or section, **Partial** = mentioned only, **Missing**), where it is answered or what is needed, who answers it today (competitors), and priority.
- **Answer format**: direct answer in the first 40–60 words after a question-style heading; then detail; definitions, numbered steps, comparison tables, lists; self-contained answer blocks that can be quoted alone.
- **FAQ / Q&A / HowTo structure**: visible FAQ on key pages, marked up with FAQPage where appropriate.
- **Extractability**: answers in plain HTML text (not only in images, sliders or scripts); clear headings phrased like queries.
- **Depth and freshness**: guides on the core topics, updated recently, with visible dates.
- **Author / E-E-A-T**: named authors or experts, credentials, sources for figures, consistent facts; flag outdated or wrong facts (laws, tax thresholds, prices) and recommend verification before publishing.

### 4.3 Pillar GEO: Generative AI search and entity

- **AI crawler access**: results of 3.6; firewall/CDN blocks.
- **llms.txt / machine-readable summary**: `/llms.txt` (and `/llms-full.txt`) present, accurate and consistent with the site.
- **Entity clarity**: one consistent description of who the business is, what it offers, where, since when, for whom, in which languages; About page; social profiles linked; schema @id and sameAs; name collisions with other businesses checked.
- **Consistency across the web**: same facts (name, address, phone, prices, capacity, hours) on the site, GBP, social profiles, directories, marketplaces/OTAs; flag clones, wrong third-party listings and stale indexed pages.
- **Third-party mentions and authority**: press, directories, reviews, guides, partner sites that mention the business; competitors that AI answers cite instead.
- **AI answer spot test**: results of 3.7.
- **Citable assets** (recommendations): answer-first guides, comparison tables, public data sheets, calculators or tools, short articles on professional networks, always using only verified facts.

### 4.4 Competitor benchmark (optional, when competitors are known or appear in category searches)

Compare 2–4 competitors on: indexable pages and content depth, question coverage, FAQ/schema, speed, local/GBP signals, languages, llms.txt and AI crawler access, and who is cited in the AI spot test. Present as a compact table with the same checks for each site.

## 5. Scoring model

Use the same fixed rubric on every audit and re-run so scores are comparable. Each pillar is scored out of 100 as the sum of its weighted items.

**SEO (100)**

| Item               | Max | How to score                                                                                                                                                                                                                                                                                                                            |
| ------------------ | --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Crawl & indexation | 20  | Start at 20; deduct for: no robots.txt (−2), no XML sitemap (−3), canonical tags missing (−3 if under half of pages, −1 if some), www/apex not redirected (−1), duplicate indexable home variants (−1), transport failures (−3 if ≥10%, −1 if ≥3%), directory listing on (−1), broken internal links (−1), private pages indexable (−1) |
| Performance        | 20  | 20 × mean mobile Lighthouse Performance / 100, minus 1 per tested page with mobile LCP > 4 s or weight > 5 MB                                                                                                                                                                                                                           |
| On-page            | 25  | Share of pages with titles 30–60 chars (5) + descriptions 70–160 chars (5) + exactly one H1 (4) + images with descriptive alt (3) + images with width/height (2) + Open Graph (3) + unique titles (3)                                                                                                                                   |
| Structured data    | 15  | Suitable entity type on homepage (4) + share of ~16 recommended entity fields (5) + share of visible-FAQ pages with FAQPage (3) + share of pages with any JSON-LD (3)                                                                                                                                                                   |
| Local / NAP        | 10  | Judged: address, phone, map/GBP, consistency across site, schema, GBP and listings                                                                                                                                                                                                                                                      |
| International      | 10  | html lang correct (2) + hreflang present (2) + absolute hreflang (2) + hreflang targets 200 (2) + x-default (1) + canonicals agree (1). Single-language sites: score language declaration and consistency; if not applicable, keep the item and explain                                                                                 |

**AEO (100)**

| Item                          | Max | How to score                                                                                 |
| ----------------------------- | --- | -------------------------------------------------------------------------------------------- |
| Buyer/guest-question coverage | 35  | Share of question-map questions covered (partial = half)                                     |
| FAQ schema on real questions  | 20  | FAQPage markup on pages with a visible FAQ (14) + visible FAQ across languages/key pages (6) |
| Extractable formatting        | 20  | Judged: answer-first paragraphs, question headings, lists, tables, plain text                |
| Content depth & freshness     | 15  | Judged: guides on core topics, recency, visible dates                                        |
| Author / E-E-A-T signals      | 10  | Judged: authors, team, About, reviews, sources, accurate facts                               |

**GEO (100)**

| Item                               | Max | How to score                                                                                                          |
| ---------------------------------- | --- | --------------------------------------------------------------------------------------------------------------------- |
| AI crawler access                  | 25  | Share of tested crawler user agents getting HTTP 200 (12) + no robots.txt rule blocking AI bots (8) + reliability (5) |
| llms.txt / machine-readable        | 10  | /llms.txt returns 200 (7) + /llms-full.txt returns 200 (3); reduce if content is wrong or stale                       |
| Entity clarity                     | 25  | Judged: consistent description, About, social links, schema @id/sameAs, no confusing collisions                       |
| Third-party mentions & consistency | 20  | Judged: mentions, reviews, directories, consistent facts across listings                                              |
| AI answer spot test                | 20  | Judged from 3.7: brand and fact prompts correct, category prompts citing the business                                 |

**Overall** = 50% SEO + 25% AEO + 25% GEO, rounded down so it is never overstated.

**Grade**: 90–100 Excellent · 75–89 Good · 60–74 Fair (acceptable) · 40–59 Weak · 0–39 Critical.

If an item cannot be measured, do not guess: either score it from the public evidence available and say which evidence was used, or exclude it and rescale that pillar proportionally, stating this in the score breakdown in plain client language.

## 6. Findings and prioritization

**Each finding** has:

- Number, title in plain language
- Severity: **Critical** (blocks indexation, exposes private data, or seriously harms trust) · **High** · **Medium** · **Low**
- Impact (High / Medium / Low), Effort (Low = settings or a few lines; Medium = a few hours of site work or content; High = development or substantial new content)
- Pillar/area tag (SEO, AEO, GEO, schema, on-page, speed, local, trust, security) and owner (e.g. web provider, site owner, platform/CMS vendor)
- **Evidence**: what was measured, with the URL, count or value and the date
- **Fix**: a concrete action, with a ready-to-paste snippet or example where useful

Order findings by severity, then impact, then lowest effort.

**Prioritization outputs**

- Impact-vs-effort matrix (findings placed by number)
- **Quick wins**: high or useful impact, under a day each (list 5–8)
- Full action list: #, priority (P1 / P2 / P3), action, effort, impact, owner, related finding
- **Roadmap**:
  - **Days 1–30, fix what blocks**: critical/technical blockers, indexation, AI crawler access, trust/legal basics, biggest speed issues
  - **Days 31–60, on-page, content and measurement**: schema, H1/titles/descriptions, FAQ and answer content, local/GBP consistency, analytics/Search Console setup
  - **Days 61–90, polish, authority and measure**: llms.txt, third-party mentions, multilingual cleanup, hygiene, then re-run the audit against the baseline
- **Day-90 targets** table: indicator, today, day 90 (e.g. worst mobile LCP, questions with a dedicated answer, pages with one H1, AI crawlers allowed, overall score)
- **Needed from the client**: accesses, facts to confirm, approvals. Every site change requires the owner's approval.

## 7. Client-ready deliverable

**Format**: HTML designed for print, exported to PDF (e.g. headless Chrome `--print-to-pdf`), plus the HTML source. Render every page to an image and check it visually: no overflow, cut tables, overlapping text, broken characters or empty pages.

**Structure**

1. **Cover**: report title "SEO, AEO & GEO Audit", site and client name, one-paragraph description of scope, overall score with grade and a one-sentence verdict, SEO / AEO / GEO scores, site and platform, prepared for, data collection date and time with time zone, scope (URLs in sitemap / pages analyzed, pages tested for speed, crawlers tested, read-only).
2. **01 · Executive summary**: score cards for SEO, AEO, GEO and Overall (with previous scores if a re-run); a short paragraph on what works; 4–6 key findings as bold lead-in + evidence; **biggest opportunity** in one or two sentences; top 5 findings.
3. **Since the previous run** (re-runs only): item-by-item before / now / change table.
4. **02 · Score breakdown**: each pillar with its items, points earned / max and percentage, and the overall formula.
5. **Crawl, indexation and site health**: live checks table (check, status OK / Review / Fix, evidence).
6. **Speed and Core Web Vitals**: table per page and device, LCP chart against the 2.5 s target, weight breakdown, mobile screenshot.
7. **Technical and on-page SEO**: homepage values and template checks across all analyzed pages (share passing), with a small chart.
8. **Structured data**: entity, template schema, FAQPage, breadcrumbs, validity, types found.
9. **Local SEO and international**: NAP, map/GBP, WhatsApp, social profiles, languages and hreflang.
10. **Trust, E-E-A-T and security**.
11. **Question map (AEO)**: table of questions with coverage, where / what is needed, priority.
12. **GEO: generative AI search visibility**: crawler access grid, llms.txt, entity markup, third-party mentions, AI spot-test table (prompt, type, result, observed answer and sources).
13. **Competitor benchmark** (if done).
14. **Findings, ranked by impact**.
15. **Prioritization**: impact-vs-effort matrix and quick wins.
16. **Full action list**.
17. **Plan for 30/60/90 days** with day-90 targets and what is needed from the client.
18. **Suggested rewrites and drafts**: titles, meta descriptions and H1 with character counts; FAQ text; JSON-LD; llms.txt; robots/redirect snippets, marked as drafts that need approval and a test before going live.
19. **Recommended next steps for authority** (optional): citable assets.

Merge or drop sections that do not apply (e.g. no local presence for a purely online product), but keep the executive summary first and the scores consistent everywhere.

**Presentation rules**

- Use the **client's own brand colors** and logo (from the brand guide, or extracted from the site CSS and logo). Keep text contrast at least 4.5:1; use neutral backgrounds and clear status colors (OK / Review / Fix).
- Write for the client: plain language, short sentences, explain technical terms once (e.g. "structured data (JSON-LD)").
- Write in the client's language.
- Every finding cites concrete evidence: URLs, counts, measured values, dates.
- **Never invent data**: no estimated traffic, rankings, review counts or AI answers. Mark unavailable checks as not measured, without speculating.
- **Leave out internal material**: no "Limits", "Method", "Tools", "Data sources", "Files", file paths, scripts, workspace locations, agent or process notes, or notes about how the report was produced. Mention a data limitation only where it matters to a finding, in one client-friendly sentence.
- Do not include raw artifact lists or appendices of internal files.
- Footer on each page: report title · client · date, and page number.
- Label drafts as drafts. Nothing is published or changed on the site without the owner's approval.
- Deliver the report to the requester for review; do not send it to the client unless explicitly asked.

## 8. Re-runs

- Reuse the same scope, checks, prompts and rubric as the baseline.
- Add the "Since the previous run" comparison (scores and key metrics before / now / change).
- Note what changed on the site (e.g. Last-Modified headers, content differences) and what changed outside it (listings, AI answers, lab network conditions).
- Keep the same prompt list for the AI spot test and add new prompts only as additions.

## 9. Final checklist before delivery

- [ ] Scores add up; overall = 50% SEO + 25% AEO + 25% GEO, rounded down; same numbers on cover, summary and breakdown
- [ ] Every finding has evidence with URL/value and a concrete fix
- [ ] No invented metrics; unmeasured items are marked, not estimated
- [ ] Client brand colors and logo applied; contrast checked
- [ ] No internal Limits / Method / Tools / Files / paths / process notes in the client report
- [ ] Drafts (titles, FAQ, schema, llms.txt) use only verified facts
- [ ] PDF rendered and every page visually checked
- [ ] Nothing on the site, DNS, hosting, Search Console or listings was changed
