'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const cardsPath = path.join(root, 'data', 'cards.json');
const sourceDir = path.join(root, '.tmp', 'sources', 'tarotrun');
const sourceBase = 'https://tarot.run/zh/library/cards';

function decodeEntities(value) {
  return String(value || '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&ldquo;/gi, '“')
    .replace(/&rdquo;/gi, '”')
    .replace(/&lsquo;/gi, '‘')
    .replace(/&rsquo;/gi, '’');
}

function toText(value) {
  return decodeEntities(String(value || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .replace(/金币/g, '星币');
}

function paragraphsFrom(html) {
  return [...String(html || '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((match) => toText(match[1]))
    .filter(Boolean);
}

function joinParagraphs(paragraphs) {
  return paragraphs.filter(Boolean).join('\n\n');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function sectionBlocks(html) {
  return [...String(html || '').matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>([\s\S]*?)<\/section>/gi)]
    .map((match) => ({
      heading: toText(match[1]),
      body: match[2]
    }));
}

function findSection(blocks, predicate) {
  return blocks.find((block) => predicate(block.heading)) || null;
}

function parseMainUpright(block, name) {
  if (!block) return '';
  const beforeFirstSubheading = block.body.split(/<h3\b/i)[0];
  const paragraphs = paragraphsFrom(beforeFirstSubheading);
  if (paragraphs.length) return joinParagraphs(paragraphs);
  return joinParagraphs(paragraphsFrom(block.body));
}

function parseSubsection(block, heading) {
  if (!block) return '';
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<h3\\b[^>]*>${escaped}<\\/h3>([\\s\\S]*?)(?=<h3\\b|<\\/section>|$)`, 'i');
  const match = block.body.match(re);
  return match ? joinParagraphs(paragraphsFrom(match[1])) : '';
}

function parseYesNo(block) {
  if (!block) return { verdict: '', text: '' };
  const badge = block.body.match(/<span\b[^>]*>([\s\S]*?)<\/span>/i);
  return {
    verdict: badge ? toText(badge[1]) : '',
    text: joinParagraphs(paragraphsFrom(block.body))
  };
}

function parseCorrespondences(block) {
  const result = {};
  if (!block) return result;
  const pairs = [...block.body.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)];
  for (const pair of pairs) {
    const key = toText(pair[1]);
    const value = toText(pair[2]);
    if (key && value) result[key] = value;
  }
  return result;
}

function parsePage(html, card) {
  const blocks = sectionBlocks(html);
  const uprightBlock = findSection(blocks, (heading) => heading.endsWith('正位含义'));
  const reversedBlock = findSection(blocks, (heading) => heading.endsWith('逆位含义'));
  const adviceBlock = findSection(blocks, (heading) => heading === '建议');
  const yesNoBlock = findSection(blocks, (heading) => heading.includes('是非题'));
  const symbolismBlock = findSection(blocks, (heading) => heading === '牌面象征与图像');
  const correspondenceBlock = findSection(blocks, (heading) => heading === '对应关系');
  const updatedMatch = String(html).match(/最后更新：\s*([^<]+)/);

  return {
    symbolism: joinParagraphs(paragraphsFrom(symbolismBlock?.body || '')),
    upright: parseMainUpright(uprightBlock, card.name),
    reversed: joinParagraphs(paragraphsFrom(reversedBlock?.body || '')),
    love: parseSubsection(uprightBlock, '感情与关系'),
    career: parseSubsection(uprightBlock, '事业与财运'),
    advice: joinParagraphs(paragraphsFrom(adviceBlock?.body || '')),
    yesNo: parseYesNo(yesNoBlock),
    correspondences: parseCorrespondences(correspondenceBlock),
    source: {
      name: 'Tarot Run',
      url: `${sourceBase}/${slugify(card.en)}`,
      updatedAt: updatedMatch ? toText(updatedMatch[1]) : ''
    }
  };
}

function main() {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Missing cached source pages: ${sourceDir}`);
  }
  const cards = JSON.parse(fs.readFileSync(cardsPath, 'utf8'));
  const missing = [];
  const incomplete = [];

  for (const card of cards) {
    const slug = slugify(card.en);
    const file = path.join(sourceDir, `${slug}.html`);
    if (!fs.existsSync(file)) {
      missing.push(`${card.name} (${slug})`);
      continue;
    }
    const details = parsePage(fs.readFileSync(file, 'utf8'), card);
    if (!details.symbolism || !details.upright || !details.reversed || !details.love || !details.career || !details.advice) {
      incomplete.push(`${card.name} (${slug})`);
    }
    card.details = details;
  }

  if (missing.length || incomplete.length) {
    throw new Error([
      missing.length ? `Missing pages: ${missing.join(', ')}` : '',
      incomplete.length ? `Incomplete sections: ${incomplete.join(', ')}` : ''
    ].filter(Boolean).join('\n'));
  }

  fs.writeFileSync(cardsPath, `${JSON.stringify(cards, null, 2)}\n`, 'utf8');
  const sourceCount = cards.filter((card) => card.details?.source?.url).length;
  console.log(`Enriched ${cards.length} cards from Tarot Run; ${sourceCount} sources recorded.`);
}

main();
