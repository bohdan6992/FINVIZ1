// Multi-ticker FINVIZ scraper via Netlify Function
// GET /.netlify/functions/finviz-multi?tickers=AAPL,MSFT,NVDA
import * as cheerio from "cheerio";

const UASTR =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36";

async function fetchOne(symbol) {
  const url = `https://finviz.com/quote.ashx?t=${encodeURIComponent(symbol)}`;
  const r = await fetch(url, {
    headers: {
      "User-Agent": UASTR,
      "Accept-Language": "en-US,en;q=0.9",
      "Referer": "https://finviz.com/"
    }
  });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
  const html = await r.text();
  const $ = cheerio.load(html);

  // Snapshot table
  const kv = {};
  const cells = $("table.snapshot-table2 td")
    .toArray()
    .map((td) => $(td).text().trim());
  for (let i = 0; i < cells.length - 1; i += 2) {
    const key = cells[i].replace(/\s+/g, " ");
    const val = cells[i + 1];
    if (key) kv[key] = val;
  }

  // Name / Sector / Industry / Country (fallbacks)
  const name =
    $("table.fullview-title b").first().text().trim() ||
    $("td.fullview-title").find("a, b").first().text().trim() ||
    null;

  let sector = null, industry = null, country = null;
  const profLinks = $("table.fullview-profile td a")
    .toArray()
    .map((a) => $(a).text().trim());
  if (profLinks.length >= 3) {
    sector = profLinks[0] || null;
    industry = profLinks[1] || null;
    country = profLinks[2] || null;
  }

  const price =
    kv["Price"] ||
    $("b#quote-price").text().trim() ||
    $("td.snapshot-td2:contains('Price')").next().text().trim() ||
    null;

  const fields = {
    ...kv,
    Name: name,
    Sector: sector,
    Industry: industry,
    Country: country
  };

  return {
    symbol,
    source: url,
    fetched_at: new Date().toISOString(),
    price,
    fields
  };
}

export async function handler(event) {
  try {
    const qs = event.queryStringParameters || {};
    const list =
      (qs.tickers || qs.symbol || "AAPL")
        .split(/[,\s]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

    // Process in chunks to be polite
    const chunks = [];
    for (let i = 0; i < list.length; i += 8) chunks.push(list.slice(i, i + 8));
    const results = [];
    for (const group of chunks) {
      const batch = await Promise.allSettled(group.map(fetchOne));
      for (const [i, res] of batch.entries()) {
        const symbol = group[i];
        if (res.status === "fulfilled") results.push(res.value);
        else results.push({ symbol, error: String(res.reason) });
      }
    }

    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "s-maxage=120, stale-while-revalidate=600"
      },
      body: JSON.stringify({ ok: true, count: results.length, results })
    };
  } catch (e) {
    return {
      statusCode: 500,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*"
      },
      body: JSON.stringify({ ok: false, error: String(e) })
    };
  }
}