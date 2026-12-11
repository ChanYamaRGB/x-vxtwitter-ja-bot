// ポストの言語とメディア一覧を取得する。
// 1) api.vxtwitter.com（埋め込み本体と同じサービス。lang と media_extended が取れる）
// 2) api.fxtwitter.com（予備。tweet.lang と tweet.media.all が取れる）
// どちらも公開ポストの読み取り専用APIで、ログインは不要。

const UA = 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)';
const TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;

const cache = new Map(); // id -> { at:number, info:object|null }

async function fetchJson(url, fetchImpl) {
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function normalizeVx(data) {
  if (!data || typeof data !== 'object') return null;
  const media = (data.media_extended ?? [])
    .filter((m) => m && m.url)
    .map((m) => ({
      url: m.url,
      type: m.type ?? 'image',
      altText: m.altText ?? '',
    }));
  return {
    lang: data.lang ?? null,
    text: data.text ?? '',
    media,
    sensitive: Boolean(data.possibly_sensitive ?? data.possiblySensitive),
    source: 'vxtwitter',
  };
}

function normalizeFx(data) {
  const tweet = data?.tweet;
  if (!tweet) return null;
  const all = tweet.media?.all ?? [];
  const media = all
    .filter((m) => m && m.url)
    .map((m) => ({
      url: m.url,
      // FxTwitter は photo / video / gif。添付時の扱いは image と同じでよい。
      type: m.type === 'photo' ? 'image' : (m.type ?? 'image'),
      altText: m.altText ?? '',
    }));
  return {
    lang: tweet.lang ?? null,
    text: tweet.text ?? '',
    media,
    sensitive: Boolean(tweet.possibly_sensitive),
    source: 'fxtwitter',
  };
}

/**
 * @returns {Promise<{lang:string|null,text:string,media:object[],sensitive:boolean,source:string}|null>}
 * 取得できなければ null（呼び出し側は素のvxtwitterリンクだけを投稿する）。
 */
export async function fetchPostInfo({ user, id }, fetchImpl = fetch) {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.info;

  let info = null;
  try {
    info = normalizeVx(
      await fetchJson(`https://api.vxtwitter.com/${user}/status/${id}`, fetchImpl),
    );
  } catch (err) {
    console.warn(`[vx] api.vxtwitter.com 取得失敗 (${id}): ${err.message}`);
  }
  if (!info) {
    try {
      info = normalizeFx(
        await fetchJson(`https://api.fxtwitter.com/${user}/status/${id}`, fetchImpl),
      );
    } catch (err) {
      console.warn(`[vx] api.fxtwitter.com 取得失敗 (${id}): ${err.message}`);
    }
  }

  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(id, { at: Date.now(), info });
  return info;
}

export function clearPostInfoCache() {
  cache.clear();
}
