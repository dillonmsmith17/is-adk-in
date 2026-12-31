// Small fetch helper: timeout, retries with backoff, identifiable user agent.
// Every request says who we are. setAgent() puts the site's own name on it.
let UA = "IsItIn/1.0 (+https://github.com/dillonmsmith17; ski conditions aggregator)";
export const setAgent = (name, repo) => { UA = `${name.replace(/[^A-Za-z]/g, "")}/1.0 (+https://github.com/${repo}; ski conditions aggregator)`; };
export const agent = () => UA;

// retryDelays: seconds to wait before each retry (last value repeats). Network errors carry their cause code.
export async function get(url, { type = "json", timeoutMs = 20000, retries = 1, retryDelays = [1.5], body = null } = {}) {
  const delay = a => retryDelays[Math.min(a, retryDelays.length - 1)] * 1000;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const headers = { "user-agent": UA, accept: type === "json" ? "application/json" : "text/html,*/*" };
      if (body) headers["content-type"] = "application/json";
      const res = await fetch(url, { signal: ctrl.signal, headers, method: body ? "POST" : "GET", body: body ? JSON.stringify(body) : undefined });
      if (res.status === 429 && attempt < retries) {
        // Rate limited: honour Retry-After (capped), then try again.
        const wait = Math.min(90, Number(res.headers.get("retry-after")) || 30 * (attempt + 1));
        const why = (await res.text().catch(() => "")).match(/"reason"\s*:\s*"([^"]{1,120})/)?.[1];
        lastErr = new Error(`HTTP 429 for ${url.split("?")[0]}${why ? ` (${why})` : ""}`);
        await new Promise(r => setTimeout(r, wait * 1000));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split("?")[0]}`);
      return type === "json" ? await res.json() : await res.text();
    } catch (e) {
      const cause = e.cause?.code || e.cause?.name || (e.name === "AbortError" ? `timeout after ${timeoutMs / 1000}s` : null);
      lastErr = cause && !String(e.message).includes(cause) ? new Error(`${e.message} (${cause}) for ${url.split("?")[0]}`) : e;
      if (attempt < retries) await new Promise(r => setTimeout(r, delay(attempt)));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr;
}

export const ftToM = ft => Math.round(ft * 0.3048);
export const isoDate = d => d.toISOString().slice(0, 10);
