export type Limits = { perClient: number; clientWindow: number; overall: number; overallWindow: number };

/** In memory, so it suits one running instance. */
export function createLimiter({ perClient, clientWindow, overall, overallWindow }: Limits) {
  const clients = new Map<string, number[]>();
  let all: number[] = [];
  const recent = (times: number[] | undefined, window: number, now: number) => (times ?? []).filter((time) => now - time < window);

  return {
    limited(client: string, now = Date.now()) {
      all = recent(all, overallWindow, now);
      return all.length >= overall || recent(clients.get(client), clientWindow, now).length >= perClient;
    },
    fail(client: string, now = Date.now()) {
      all = [...recent(all, overallWindow, now), now];
      for (const [key, times] of clients) if (!recent(times, clientWindow, now).length) clients.delete(key);
      clients.set(client, [...recent(clients.get(client), clientWindow, now), now]);
    },
    succeed(client: string) {
      clients.delete(client);
    },
  };
}

const minute = 60_000;
export const loginLimiter = createLimiter({ perClient: 5, clientWindow: 15 * minute, overall: 50, overallWindow: 60 * minute });

/** The first address of x-forwarded-for, as Coolify's proxy sets it. */
export function clientAddress(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}
