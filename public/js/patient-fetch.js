const TRIES = 8;

/** fetch() for long series of requests: when the server says to slow down, waits as long as it asks and tries again. */
export async function patientFetch(url, options) {
  for (let i = 1; ; i++) {
    const res = await fetch(url, options);
    const wait = Number(res.headers.get('Retry-After'));
    if (res.status !== 429 || !wait || i === TRIES) return res;
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  }
}
