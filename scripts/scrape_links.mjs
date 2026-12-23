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

async function scrapeSimpleGameGuide(maxDays = 5) {
  const res = await fetch('https://simplegameguide.com/coin-master-free-spins/', {
    headers: HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  const results = [];
  const seen = new Set();
  const parts = html.split('<div class="reward-box">');

  let dayCount = 0;
  for (let i = 1; i < parts.length && dayCount < maxDays; i++) {
    const prevChunk = parts[i - 1];
    const dateMatches = [...prevChunk.matchAll(/<strong>([^<]{4,40})<\/strong>/gi)];
    const rawDate = dateMatches.length > 0
      ? decodeHtml(dateMatches[dateMatches.length - 1][1]).replace(/:$/, '').trim()
      : 'Gần đây';

    // Take content up to the next ad/code-block or next date header
    const boxChunk = parts[i].split(/<div class=['"]code-block|<div><strong>/i)[0];
    const itemRe = /data-link="(https?:\/\/[^"]+)"[\s\S]*?<span>([^<]+)<\/span>/gi;

    let foundInDay = 0;
    let itemMatch;
    while ((itemMatch = itemRe.exec(boxChunk)) !== null) {
      const url = decodeHtml(itemMatch[1]);
      const title = decodeHtml(itemMatch[2]);
      if (!seen.has(url)) {
        seen.add(url);
        results.push({
          title,
          url,
          date: rawDate,
          source: 'SimpleGameGuide',
        });
        foundInDay++;
      }
    }
    if (foundInDay > 0) dayCount++;
  }
  return results;
}

const links = await scrapeSimpleGameGuide(5);
if (links.length === 0) {
  console.error('No links scraped — keeping existing feed.');
  process.exit(1);
}

const outPath = 'feed/links.json';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(
  outPath,
  JSON.stringify(
    {
      updatedAt: new Date().toISOString(),
      count: links.length,
      links,
    },
    null,
    2
  ) + '\n',
  'utf8'
);

console.log(`Updated ${outPath} with ${links.length} links.`);
