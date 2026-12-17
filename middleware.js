/* Vercel Routing Middleware - 3 viec cho tro ly AI:
   1. "/" voi Accept: text/markdown  -> ban Markdown cua trang chu
   2. "/index.md"                    -> cung ban Markdown do
   3. "/mcp"                         -> may chu MCP chi doc (tim shop)
   Du lieu lay truc tiep tu Google Sheet nen them shop la tu cap nhat.
   KHONG tra ve ma coupon: nguoi mua phai mo trang Defio de giu tracking affiliate. */
export const config = { matcher: ['/', '/index.md', '/mcp'] };

const SITE = 'https://defiocoupon.com';
const SHEET = 'https://opensheet.elk.sh/1jzl1UmcEQBO-LJuOtzLkAiZ1xm5UjjR5v2qOJL3OQ3A/M%C3%A3%20Coupon';
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id'
};

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/* Gom cac dong coupon theo shop, shop moi nhat len truoc */
async function loadStores() {
  const res = await fetch(SHEET);
  if (!res.ok) throw new Error('sheet ' + res.status);
  const rows = await res.json();
  const map = new Map();
  for (const r of rows) {
    const name = String(r['Brand'] || '').trim();
    const slug = slugify(name);
    if (!slug) continue;
    if (!map.has(slug)) map.set(slug, { store: name, url: SITE + '/coupons/' + slug, categories: [], offers: [] });
    const store = map.get(slug);
    for (const c of String(r['Category'] || '').split(',')) {
      const cat = c.trim();
      if (cat && !store.categories.includes(cat)) store.categories.push(cat);
    }
    const title = String(r['Tiêu đề tiếng Anh'] || '').trim();
    if (title) store.offers.push({ title, discount: String(r['% Giảm'] || '').trim() });
  }
  return Array.from(map.values()).reverse();
}

function toMarkdown(stores) {
  const lines = [
    '# Defio Coupon',
    '',
    '> Promo codes and deals from independent brands. Open a store page to reveal its code, then paste it at checkout on the store\'s own site.',
    '',
    'We may earn a commission when you use a code or link to buy something.',
    '',
    '## Stores (' + stores.length + ')',
    ''
  ];
  for (const s of stores) {
    const offers = s.offers.map(o => o.title + (o.discount ? ' (' + o.discount + ')' : '')).join('; ');
    lines.push('- [' + s.store + '](' + s.url + ')' + (s.categories.length ? ' - ' + s.categories.join(', ') : '') + (offers ? ': ' + offers : ''));
  }
  lines.push('', '## More', '',
    '- [Blog](' + SITE + '/blog)',
    '- [About](' + SITE + '/about)',
    '- [Contact](' + SITE + '/contact): taiflows@defio.io',
    '- [Terms of use](' + SITE + '/terms-of-use)',
    '- [Privacy policy](' + SITE + '/privacy-policy)', '- [Security](' + SITE + '/security)',
    '- [Sitemap](' + SITE + '/sitemap.xml)', '');
  return lines.join('\n');
}

const TOOLS = [
  {
    name: 'search_coupons',
    description: 'Search Defio Coupon stores by brand, offer keyword or category. Returns offer titles, discounts and the store page where the code can be revealed.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Brand, keyword or category, for example "microphone" or "AI & SaaS"' } },
      required: ['query']
    }
  }
];

async function searchCoupons(query) {
  const q = String(query || '').trim().toLowerCase();
  const stores = await loadStores();
  return stores.filter(s => {
    const text = [s.store, s.categories.join(' '), s.offers.map(o => o.title).join(' ')].join(' ').toLowerCase();
    return !q || text.includes(q);
  }).slice(0, 10);
}

function json(body, status) {
  return new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS) });
}
const rpcResult = (id, result) => json({ jsonrpc: '2.0', id, result });
const rpcError = (id, code, message, status) => json({ jsonrpc: '2.0', id, error: { code, message } }, status);

async function handleMcp(request) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405, headers: Object.assign({ Allow: 'POST, OPTIONS' }, CORS) });

  let msg;
  try {
    const text = await request.text();
    if (text.length > 10000) return rpcError(null, -32600, 'Request too large', 413);
    msg = JSON.parse(text);
  } catch (e) {
    return rpcError(null, -32700, 'Parse error', 400);
  }
  if (!msg || Array.isArray(msg) || typeof msg.method !== 'string') return rpcError(null, -32600, 'Invalid request', 400);
  if (msg.id === undefined) return new Response(null, { status: 202, headers: CORS });

  const params = msg.params || {};
  if (msg.method === 'initialize') {
    return rpcResult(msg.id, {
      protocolVersion: PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : PROTOCOLS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'defio-coupon', title: 'Defio Coupon', version: '1.0.0' }
    });
  }
  if (msg.method === 'ping') return rpcResult(msg.id, {});
  if (msg.method === 'tools/list') return rpcResult(msg.id, { tools: TOOLS });
  if (msg.method === 'tools/call') {
    if (params.name !== 'search_coupons') return rpcError(msg.id, -32602, 'Unknown tool');
    try {
      const found = await searchCoupons(params.arguments && params.arguments.query);
      return rpcResult(msg.id, { content: [{ type: 'text', text: JSON.stringify(found) }] });
    } catch (e) {
      return rpcResult(msg.id, { content: [{ type: 'text', text: 'Store data is temporarily unavailable.' }], isError: true });
    }
  }
  return rpcError(msg.id, -32601, 'Method not found');
}

export default async function middleware(request) {
  const path = new URL(request.url).pathname;
  if (path === '/mcp') return handleMcp(request);

  const wantsMarkdown = path === '/index.md' || /text\/markdown/i.test(request.headers.get('accept') || '');
  if (!wantsMarkdown) return; // nguoi xem binh thuong: phuc vu HTML nhu cu

  try {
    const body = toMarkdown(await loadStores());
    return new Response(body, {
      headers: {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'Vary': 'Accept',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (e) {
    if (path === '/index.md') return new Response('Temporarily unavailable', { status: 503 });
    return; // Sheet loi thi tra HTML, khong lam hong trang chu
  }
}
