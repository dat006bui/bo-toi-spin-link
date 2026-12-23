import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
};

function decodeHtml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .trim();
}

function extractSpinCount(title) {
  const m = title.match(/(\d+)\s*spins?/i);
  return m ? parseInt(m[1], 10) : 0;
}

function classifyLink(title, url) {
  const lowerTitle = title.toLowerCase();
  const lowerUrl = url.toLowerCase();
  const spins = extractSpinCount(title);

  // Random / mystery / coin / special reward links
  if (
    lowerTitle.includes('coin') ||
    lowerTitle.includes('gift') ||
    lowerTitle.includes('random') ||
    lowerTitle.includes('mystery') ||
    lowerTitle.includes('bonus') ||
    lowerTitle.includes('chest') ||
    lowerTitle.includes('card') ||
    lowerUrl.includes('pe_email') ||
    lowerUrl.includes('pe_help') ||
    lowerUrl.includes('pe_rich')
  ) {
    return { category: 'RANDOM_GIFT', spinCount: spins };
  }

  // High-spin links (e.g. 150, 200, 300+ spins)
  if (spins >= 150) {
    return { category: 'HOT_SPIN', spinCount: spins };
  }

  return { category: 'SPIN', spinCount: spins };
}

function getDedupeKey(url) {
  try {
    const u = new URL(url);
    const c = u.searchParams.get('c');
    if (c) return `c:${c.toLowerCase()}`;
    const lt = u.searchParams.get('lt');
    if (lt) return `lt:${lt}`;
  } catch {}
  return url.trim().toLowerCase();
}

async function scrapeSimpleGameGuide(maxDays = 7) {
  const res = await fetch('https://simplegameguide.com/coin-master-free-spins/', {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`SGG HTTP ${res.status}`);
  const html = await res.text();

  const results = [];
  const parts = html.split('<div class="reward-box">');

  let dayCount = 0;
  for (let i = 1; i < parts.length && dayCount < maxDays; i++) {
    const prevChunk = parts[i - 1];
    const dateMatches = [...prevChunk.matchAll(/<strong>([^<]{4,40})<\/strong>/gi)];
    const rawDate = dateMatches.length > 0
      ? decodeHtml(dateMatches[dateMatches.length - 1][1]).replace(/:$/, '').trim()
      : 'Gần đây';

    const boxChunk = parts[i].split(/<div class=['"]code-block|<div><strong>/i)[0];
    const itemRe = /data-link="(https?:\/\/[^"]+)"[\s\S]*?<span>([^<]+)<\/span>/gi;

    let foundInDay = 0;
    let itemMatch;
    while ((itemMatch = itemRe.exec(boxChunk)) !== null) {
      const url = decodeHtml(itemMatch[1]);
      const title = decodeHtml(itemMatch[2]);
      const { category, spinCount } = classifyLink(title, url);
      results.push({
        title,
        url,
        date: rawDate,
        category,
        spinCount,
        source: 'SimpleGameGuide',
      });
      foundInDay++;
    }
    if (foundInDay > 0) dayCount++;
  }
  return results;
}

async function scrapePocketGamer(maxItems = 25) {
  const res = await fetch('https://www.pocketgamer.com/coin-master/free-spins/', {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`PG HTTP ${res.status}`);
  const html = await res.text();

  const matches = [
    ...html.matchAll(/<a[^>]+href="(https:\/\/coinmaster-daily\.com\/\?gift=\d+)"[^>]*>([^<]+)<\/a>/gi),
  ].slice(0, maxItems);

  const results = [];
  // Resolve redirects in small batches of 5 so we get exact rewards.coinmaster.com URLs
  for (let i = 0; i < matches.length; i += 5) {
    const batch = matches.slice(i, i + 5);
    const resolved = await Promise.all(
      batch.map(async ([, giftUrl, rawTitle]) => {
        const title = decodeHtml(rawTitle);
        try {
          const r = await fetch(giftUrl, {
            headers: HEADERS,
            redirect: 'manual',
            signal: AbortSignal.timeout(6000),
          });
          const loc = r.headers.get('location') || giftUrl;
          const finalUrl = loc.startsWith('http') ? loc : giftUrl;
          const { category, spinCount } = classifyLink(title, finalUrl);
          return {
            title,
            url: finalUrl,
            date: 'Gần đây',
            category,
            spinCount,
            source: 'PocketGamer',
          };
        } catch {
          return null;
        }
      })
    );
    for (const item of resolved) {
      if (item) results.push(item);
    }
  }
  return results;
}

const merged = [];
const seenKeys = new Set();

function addItems(items) {
  for (const item of items) {
    const key = getDedupeKey(item.url);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      merged.push(item);
    }
  }
}

try {
  const sgg = await scrapeSimpleGameGuide(7);
  console.log(`SimpleGameGuide: ${sgg.length} links`);
  addItems(sgg);
} catch (e) {
  console.warn('SimpleGameGuide failed:', e.message);
}

try {
  const pg = await scrapePocketGamer(25);
  console.log(`PocketGamer: ${pg.length} links`);
  addItems(pg);
} catch (e) {
  console.warn('PocketGamer failed:', e.message);
}

if (merged.length === 0) {
  console.error('No links scraped from any source — keeping existing feed.');
  process.exit(1);
}

// Keep date order from SGG, and within the same date surface higher spin counts first
const dateOrder = [];
const byDate = new Map();
for (const item of merged) {
  if (!byDate.has(item.date)) {
    dateOrder.push(item.date);
    byDate.set(item.date, []);
  }
  byDate.get(item.date).push(item);
}

const sorted = [];
for (const d of dateOrder) {
  const list = byDate.get(d);
  list.sort((a, b) => (b.spinCount || 0) - (a.spinCount || 0));
  sorted.push(...list);
}

const outPath = 'feed/links.json';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(
  outPath,
  JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      count: sorted.length,
      links: sorted,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

const hotCount = sorted.filter(x => x.category === 'HOT_SPIN').length;
const giftCount = sorted.filter(x => x.category === 'RANDOM_GIFT').length;
console.log(`Updated ${outPath}: ${sorted.length} total (${hotCount} HOT_SPIN, ${giftCount} RANDOM_GIFT).`);
