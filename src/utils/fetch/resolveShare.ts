import { Cache } from "../cache";

const proxy = process.env.API_PROXY;

const MAX_HOPS = 5;
const MAX_ATTEMPTS = 3;
const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36";

// Matches both post URL forms: threads.com/@user/post/CODE and threads.com/t/CODE
const POST_URL_REGEX =
  /threads\.(?:com|net)\/(?:@([\w.]+)\/post|t)\/([A-Za-z0-9_-]+)/;

function matchPostUrl(text: string) {
  // JSON-embedded URLs escape slashes (threads.com\/@user\/post\/CODE)
  const match = text.replace(/\\\//g, "/").match(POST_URL_REGEX);
  if (!match) return null;
  return { username: match[1] as string | undefined, post: match[2] };
}

// Threads rate-limits (429) per exit IP, and the rotating proxy only switches IP on a new
// connection. Bun would otherwise reuse one connection, pinning every lookup to a throttled IP.
async function fetchOnFreshIp(
  url: string,
  init: RequestInit,
  attemptsLeft = MAX_ATTEMPTS
): Promise<Response> {
  const res = await fetch(url, { ...init, proxy, keepalive: false });
  if (res.status == 429 && attemptsLeft > 1) {
    return fetchOnFreshIp(url, init, attemptsLeft - 1);
  }
  return res;
}

async function lookUpShare(share: string) {
  const shareUrl = `https://www.threads.com/share/${share}/`;

  // Threads sends a 302 to the canonical post URL for non-browser user
  // agents, so walk the redirect chain without a browser UA first. The chain
  // may include intermediate hops (canonicalization, .net -> .com) and
  // relative Location headers, so resolve and follow each hop.
  let url = shareUrl;
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    const res = await fetchOnFreshIp(url, { redirect: "manual" });
    const location = res.headers.get("location");
    if (!location) {
      console.log(
        `[SHARE] share=${share} hop=${hop} status=${res.status} no location header`
      );
      break;
    }
    const next = new URL(location, url).toString();
    const found = matchPostUrl(next);
    if (found) return found;
    if (next === url) break;
    url = next;
  }

  // Fallback: Threads didn't 302 us to the post URL directly. Fetch as a
  // browser, following redirects, and look for the post URL in the final
  // URL or in the page HTML (og:url / canonical / embedded JSON).
  try {
    const res = await fetchOnFreshIp(shareUrl, {
      redirect: "follow",
      headers: { "User-Agent": BROWSER_UA },
    });
    const fromFinalUrl = matchPostUrl(res.url);
    if (fromFinalUrl) return fromFinalUrl;
    const fromBody = matchPostUrl(await res.text());
    if (fromBody) return fromBody;
    console.log(
      `[SHARE] share=${share} fallback failed status=${res.status} finalUrl=${res.url}`
    );
  } catch (e: any) {
    console.log(`[SHARE] share=${share} fallback error`, e?.message ?? e);
  }

  return null;
}

// A share code always points to the same post, so entries never expire; the cap only bounds memory
const resolvedShares = new Cache<NonNullable<ReturnType<typeof matchPostUrl>>>(
  Infinity,
  10000
);

async function resolveShare(share: string) {
  const cached = resolvedShares.get(share);
  if (cached) return cached;
  const found = await lookUpShare(share);
  if (found) resolvedShares.set(share, found);
  return found;
}

export default resolveShare;
