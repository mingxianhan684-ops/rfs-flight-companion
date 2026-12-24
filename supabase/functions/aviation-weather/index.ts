import { corsHeaders as supabaseCorsHeaders } from
  "npm:@supabase/supabase-js@^2/cors";

type ProductStatus = {
  status: "ok" | "no_data" | "error";
  message?: string;
  raw?: string | null;
  reportTime?: string | number | null;
  observedAt?: string | number | null;
  flightCategory?: string | null;
  issuedAt?: string | number | null;
  validFrom?: string | number | null;
  validTo?: string | number | null;
};

const AWC_BASE = "https://aviationweather.gov/api/data";
const MAX_CACHE_ENTRIES = 128;

const cache = new Map<
  string,
  { expiresAt: number; value: Record<string, ProductStatus> }
>();

const configuredOrigins = (Deno.env.get("SKYDELTA_APP_ORIGINS") ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function getCorsHeaders(req: Request): HeadersInit {
  const requestOrigin = req.headers.get("origin") ?? "";

  // 配置 SKYDELTA_APP_ORIGINS 后只允许列出的站点。
  // 未配置时使用 Supabase SDK 示例中的通配符策略。
  const allowOrigin = configuredOrigins.length === 0
    ? "*"
    : configuredOrigins.includes(requestOrigin)
    ? requestOrigin
    : configuredOrigins[0];

  return {
    ...supabaseCorsHeaders,
    "Access-Control-Allow-Origin": allowOrigin,
    "Vary": "Origin",
  };
}

function jsonResponse(
  req: Request,
  body: unknown,
  status = 200,
): Response {
  return Response.json(body, {
    status,
    headers: {
      ...getCorsHeaders(req),
      "Content-Type": "application/json",
    },
  });
}

function normalizeCodes(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > 2) {
    return null;
  }

  const codes = [...new Set(input.map((item) =>
    typeof item === "string" ? item.trim().toUpperCase() : ""
  ))];

  if (
    codes.length < 1 ||
    codes.length > 2 ||
    codes.some((code) => !/^[A-Z0-9]{4}$/.test(code))
  ) {
    return null;
  }

  return codes.sort();
}

function noDataMap(codes: string[]): Record<string, ProductStatus> {
  return Object.fromEntries(
    codes.map((code) => [code, { status: "no_data" as const }]),
  );
}

function errorMap(
  codes: string[],
  message: string,
): Record<string, ProductStatus> {
  return Object.fromEntries(
    codes.map((code) => [
      code,
      { status: "error" as const, message },
    ]),
  );
}

function asRows(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.filter(
      (row): row is Record<string, unknown> =>
        row !== null && typeof row === "object",
    );
  }

  if (value !== null && typeof value === "object") {
    return [value as Record<string, unknown>];
  }

  return [];
}

function safeScalar(value: unknown): string | number | null {
  if (typeof value === "string" || typeof value === "number") {
    return value;
  }
  return null;
}

function stationCode(row: Record<string, unknown>): string {
  const value = row.icaoId ?? row.stationId ?? row.station ?? "";
  return String(value).trim().toUpperCase();
}

function toProductStatus(
  product: "metar" | "taf",
  row: Record<string, unknown> | undefined,
): ProductStatus {
  if (!row) return { status: "no_data" };

  if (product === "metar") {
    return {
      status: "ok",
      raw: typeof row.rawOb === "string" ? row.rawOb : null,
      reportTime: safeScalar(row.reportTime),
      observedAt: safeScalar(
        row.obsTime ?? row.receiptTime ?? row.reportTime,
      ),
      flightCategory: typeof row.fltCat === "string" ? row.fltCat : null,
    };
  }

  return {
    status: "ok",
    raw: typeof row.rawTAF === "string" ? row.rawTAF : null,
    issuedAt: safeScalar(row.issueTime ?? row.bulletinTime),
    validFrom: safeScalar(row.validTimeFrom),
    validTo: safeScalar(row.validTimeTo),
  };
}

async function fetchProduct(
  product: "metar" | "taf",
  codes: string[],
): Promise<Record<string, ProductStatus>> {
  const key = `${product}:${codes.join(",")}`;
  const existing = cache.get(key);

  if (existing && existing.expiresAt > Date.now()) {
    return existing.value;
  }

  const url = new URL(`${AWC_BASE}/${product}`);
  url.searchParams.set("ids", codes.join(","));
  url.searchParams.set("format", "json");

  let result: Record<string, ProductStatus>;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);

    let response: Response;
    try {
      response = await fetch(url, {
        method: "GET",
        headers: {
          "Accept": "application/json",
          "User-Agent":
            "SkyDelta weather proxy (https://github.com/mingxianhan684-ops/rfs-flight-companion)",
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    if (response.status === 204) {
      result = noDataMap(codes);
    } else if (!response.ok) {
      const message = response.status === 429
        ? "AWC rate limit reached; wait before retrying."
        : `AWC returned HTTP ${response.status}.`;
      result = errorMap(codes, message);
    } else {
      const text = await response.text();

      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        result = errorMap(codes, "AWC returned unreadable JSON.");
        payload = null;
      }

      if (payload !== null) {
        const rows = asRows(payload);
        result = Object.fromEntries(
          codes.map((code) => {
            const row = rows.find((candidate) => stationCode(candidate) === code);
            return [code, toProductStatus(product, row)];
          }),
        );
      }
    }
  } catch {
    result = errorMap(codes, "Weather provider unavailable or timed out.");
  }

  // METAR通常每分钟更新，TAF更新频率较低。
  // 这是每个 Edge Function 实例的短期缓存，不是跨实例全局限流器。
  const ttlMs = product === "metar" ? 60_000 : 600_000;
  cache.set(key, { expiresAt: Date.now() + ttlMs, value: result });

  if (cache.size > MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }

  return result;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(req) });
  }

  if (req.method !== "POST") {
    return jsonResponse(req, { error: "POST required." }, 405);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonResponse(req, { error: "Invalid JSON body." }, 400);
  }

  const airports = normalizeCodes(
    (body as Record<string, unknown> | null)?.airports,
  );

  if (!airports) {
    return jsonResponse(
      req,
      { error: "airports must contain one or two valid ICAO codes." },
      400,
    );
  }

  const [metar, taf] = await Promise.all([
    fetchProduct("metar", airports),
    fetchProduct("taf", airports),
  ]);

  return jsonResponse(req, {
    source: "Aviation Weather Center",
    fetchedAt: new Date().toISOString(),
    airports: airports.map((icao) => ({
      icao,
      metar: metar[icao] ?? { status: "no_data" },
      taf: taf[icao] ?? { status: "no_data" },
    })),
  });
});
