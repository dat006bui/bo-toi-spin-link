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

  // Random / mystery / coin / special channel reward links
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

function formatDetailedTitle(rawTitle, url, category, spins) {
  const lower = rawTitle.toLowerCase();
  const coinMatch = rawTitle.match(/([\d.,]+\s*[mkb]?\s*coins?)/i);
  const parts = [];
  if (spins > 0) parts.push(`${spins} Spins`);
  if (coinMatch) parts.push(coinMatch[1].replace(/coins?/i, 'Xu').trim());

  if (parts.length === 0) {
    if (lower.includes('gift') || lower.includes('random') || lower.includes('mystery')) {
      return 'Quà ngẫu nhiên (Spin / Xu)';
    }
    return rawTitle.trim() || 'Quà Spin miễn phí';
  }
  const base = parts.join(' + ');
  if (category === 'RANDOM_GIFT' && !coinMatch) {
    return `${base} (Quà đặc biệt)`;
  }
  return `${base} miễn phí`;
}

function detectChannelLabel(url) {
  const u = url.toLowerCase();
  if (u.includes('pe_fcb')) return 'Facebook chính thức';
  if (u.includes('pe_wats')) return 'WhatsApp chính thức';
  if (u.includes('pe_chatb')) return 'Messenger Chatbot';
  if (u.includes('pe_email')) return 'Email quà tặng';
  if (u.includes('pe_help')) return 'Hỗ trợ / Sự kiện';
  if (u.includes('pe_ins')) return 'Instagram chính thức';
  if (u.includes('pe_twi')) return 'X (Twitter) chính thức';
  if (u.includes('pe_rich')) return 'Sự kiện đặc biệt';
  return 'Coin Master chính thức';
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
    // SimpleGameGuide lists newest item at the top of each day's box (e.g. 6., 5., 4., ..., 1.)
    // Preserving this order guarantees strictly newest-first -> oldest-last!
    while ((itemMatch = itemRe.exec(boxChunk)) !== null) {
      const url = decodeHtml(itemMatch[1]);
      const rawTitle = decodeHtml(itemMatch[2]);
      const { category, spinCount } = classifyLink(rawTitle, url);
      const title = formatDetailedTitle(rawTitle, url, category, spinCount);
      results.push({
        title,
        detail: `Kênh: ${detectChannelLabel(url)}`,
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
            title: formatDetailedTitle(title, finalUrl, category, spinCount),
            detail: `Kênh: ${detectChannelLabel(finalUrl)}`,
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

const outPath = 'feed/links.json';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(
  outPath,
  JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      count: merged.length,
      links: merged,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

const spinCount = merged.filter(x => x.category !== 'RANDOM_GIFT').length;
const giftCount = merged.filter(x => x.category === 'RANDOM_GIFT').length;
console.log(`Updated ${outPath}: ${merged.length} total (${spinCount} SPIN, ${giftCount} RANDOM_GIFT) in newest-first order.`);
