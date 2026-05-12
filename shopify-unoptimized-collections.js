/**
 * ============================================================
 *  Shopify — Unoptimized Collections Checker
 *  Run this in the browser DevTools console while on any page
 *  of the target Shopify store.
 *
 *  What it does:
 *    1. Fetches /collections.json (paginated, up to 250/page) to
 *       retrieve every collection in the store.
 *    2. For each collection, fetches the storefront page
 *       /collections/<handle> and parses the description text.
 *    3. Flags the collection as "unoptimized" if:
 *         • It has NO description at all, OR
 *         • The description word-count is below MIN_WORD_COUNT (300).
 *    4. Logs a colour-coded summary table to the console.
 *    5. Auto-downloads a CSV: handle, title, url, word_count, issue
 *
 *  Notes:
 *    • Uses the public Storefront JSON API — no auth required.
 *    • Throttles requests to stay well under Shopify's rate limits.
 *    • Description is extracted from the rendered HTML so it works
 *      even when the description is set via a metafield or theme
 *      section rather than the plain "body_html" field.
 * ============================================================
 */

(async () => {
  // ── Config ──────────────────────────────────────────────────────────────
  const STORE_ORIGIN    = window.location.origin;   // e.g. https://mystore.myshopify.com
  const PAGE_LIMIT      = 250;                       // max allowed by Shopify JSON API
  const MIN_WORD_COUNT  = 300;                       // flag collections below this threshold
  const REQUEST_DELAY   = 500;                       // ms between requests (be polite!)
  const CSV_FILENAME    = 'shopify-unoptimized-collections.csv';

  // ── Helpers ──────────────────────────────────────────────────────────────
  const sleep  = ms => new Promise(r => setTimeout(r, ms));

  const fetchJSON = async url => {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status} → ${url}`);
    return res.json();
  };

  const fetchHTML = async url => {
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status} → ${url}`);
    return res.text();
  };

  /**
   * Count words in a string (strips HTML tags first).
   * Returns 0 for null / empty / whitespace-only strings.
   */
  const countWords = raw => {
    if (!raw) return 0;
    const text = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length === 0 ? 0 : text.split(' ').length;
  };

  /**
   * Try to extract the collection description from a rendered HTML page.
   *
   * Priority order:
   *   1. <div class="collection-description"> (common theme pattern)
   *   2. Any element whose data-section-type contains "collection"
   *   3. The first <p> inside <main> that has >20 characters
   *
   * Returns an empty string when nothing is found.
   */
  const extractDescriptionFromHTML = html => {
    const parser = new DOMParser();
    const doc    = parser.parseFromString(html, 'text/html');

    // Remove noise: nav, header, footer, scripts, styles
    ['nav', 'header', 'footer', 'script', 'style', 'noscript'].forEach(tag => {
      doc.querySelectorAll(tag).forEach(el => el.remove());
    });

    // 1. Explicit description containers (handles most themes)
    const descSelectors = [
      '.collection-description',
      '.collection__description',
      '[class*="collection-desc"]',
      '[class*="collectionDesc"]',
      '[data-collection-description]',
      '.rte',           // Shopify "Rich Text Editor" wrapper
    ];
    for (const sel of descSelectors) {
      const el = doc.querySelector(sel);
      if (el && el.innerText.trim().length > 10) return el.innerHTML;
    }

    // 2. Section with "collection" in its type attribute
    const section = doc.querySelector('[data-section-type*="collection"]');
    if (section) {
      const p = section.querySelector('p');
      if (p && p.innerText.trim().length > 20) return section.innerHTML;
    }

    // 3. First substantial <p> inside <main>
    const main = doc.querySelector('main') || doc.body;
    const paras = [...main.querySelectorAll('p')];
    const substantial = paras.find(p => p.innerText.trim().length > 20);
    if (substantial) return substantial.innerHTML;

    return '';
  };

  // ── Step 1: Fetch ALL collections via JSON API (paginated) ──────────────
  console.log('%c[Unoptimized Collections] Starting scan…', 'color:#6c63ff;font-weight:bold;font-size:13px');
  console.log(`  Store : ${STORE_ORIGIN}`);
  console.log(`  Min description length: ${MIN_WORD_COUNT} words\n`);

  const allCollections = [];
  let page = 1;

  while (true) {
    const url  = `${STORE_ORIGIN}/collections.json?limit=${PAGE_LIMIT}&page=${page}`;
    const data = await fetchJSON(url);
    const cols = data.collections ?? [];

    if (cols.length === 0) break;

    allCollections.push(...cols);
    console.log(`  ✔ Page ${page} — fetched ${cols.length} collections (running total: ${allCollections.length})`);

    if (cols.length < PAGE_LIMIT) break; // last page reached
    page++;
    await sleep(REQUEST_DELAY);
  }

  console.log(`\n📦 Total collections found: ${allCollections.length}\n`);

  if (allCollections.length === 0) {
    console.warn('No collections returned. Make sure you are running this on the correct Shopify store domain.');
    return;
  }

  // ── Step 2: Check each collection's description ──────────────────────────
  const unoptimized = [];
  const optimized   = [];

  for (let i = 0; i < allCollections.length; i++) {
    const col       = allCollections[i];
    const colURL    = `${STORE_ORIGIN}/collections/${col.handle}`;
    const progress  = `[${String(i + 1).padStart(String(allCollections.length).length, '0')}/${allCollections.length}]`;

    // ── 2a. Try body_html from the JSON response first (fastest) ──────────
    let descriptionHTML = col.body_html ?? '';
    let wordCount       = countWords(descriptionHTML);
    let source          = 'json';

    // ── 2b. If JSON gives nothing, scrape the rendered storefront page ─────
    if (wordCount === 0) {
      try {
        const html  = await fetchHTML(colURL);
        descriptionHTML = extractDescriptionFromHTML(html);
        wordCount       = countWords(descriptionHTML);
        source          = 'html';
      } catch (err) {
        console.warn(`  ⚠️  Could not fetch page for [${col.handle}]: ${err.message}`);
      }
      await sleep(REQUEST_DELAY);
    }

    // ── 2c. Classify ───────────────────────────────────────────────────────
    const noDescription = wordCount === 0;
    const tooShort      = !noDescription && wordCount < MIN_WORD_COUNT;
    const isUnoptimized = noDescription || tooShort;

    const issue = noDescription
      ? 'No description'
      : tooShort
        ? `Description too short (${wordCount} words)`
        : 'OK';

    const entry = {
      handle     : col.handle,
      title      : col.title,
      url        : colURL,
      word_count : wordCount,
      issue,
      source,
    };

    if (isUnoptimized) {
      unoptimized.push(entry);
      console.log(colURL);
    } else {
      optimized.push(entry);
    }

    // Throttle between JSON-only checks too
    if (source === 'json') await sleep(REQUEST_DELAY / 2);
  }

  // ── Step 3: Summary ──────────────────────────────────────────────────────
  const divider = '─'.repeat(65);
  console.log(`\n${divider}`);
  console.log(
    `%c📋 Results: ${unoptimized.length} unoptimized / ${allCollections.length} total collections`,
    'color:#e74c3c;font-weight:bold;font-size:13px'
  );

  const noDesc  = unoptimized.filter(c => c.issue === 'No description');
  const tooShrt = unoptimized.filter(c => c.issue !== 'No description');

  console.log(`   🔴 Missing description entirely : ${noDesc.length}`);
  console.log(`   🟡 Description below ${MIN_WORD_COUNT} words   : ${tooShrt.length}`);
  console.log(`   ✅ Optimized (≥${MIN_WORD_COUNT} words)        : ${optimized.length}`);
  console.log(divider);

  if (unoptimized.length === 0) {
    console.log('%c🎉 All collections are optimized!', 'color:#2ecc71;font-weight:bold');
    return;
  }

  console.log('\n%cUnoptimized Collection URLs:', 'font-weight:bold');
  unoptimized.forEach(c => console.log(c.url));
  console.log('');
  console.log(unoptimized.map(c => c.url).join('\n'));

  // ── Step 4: Export CSV ───────────────────────────────────────────────────
  const escape = val => `"${String(val).replace(/"/g, '""')}"`;

  const csvRows = [
    ['url'],
    ...unoptimized.map(c => [escape(c.url)]),
  ];

  const csvContent = csvRows.map(r => r.join(',')).join('\n');
  const blob       = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' }); // BOM for Excel
  const link       = document.createElement('a');

  link.href     = URL.createObjectURL(blob);
  link.download = CSV_FILENAME;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  console.log(`\n💾 CSV downloaded: ${CSV_FILENAME} (one URL per row)`);
  console.log(`   Total unoptimized: ${unoptimized.length}`);
})();
