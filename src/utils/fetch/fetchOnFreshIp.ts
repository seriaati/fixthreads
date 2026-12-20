const proxy = process.env.API_PROXY;

const MAX_ATTEMPTS = 3;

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

export default fetchOnFreshIp;
