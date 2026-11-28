import { apiErrorResponse, apiSuccessResponse, checkRateLimit, getClientIp, sanitizeString } from "@/lib/server/security";
import { validateAnalyzeRequest } from "@/lib/server/validation";
import { condenseResumeWithAi } from "@/lib/server/ai-service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const clientIp = getClientIp(request);
  const rateLimit = checkRateLimit(`condense:${clientIp}`, 20, 60 * 1000);

  const rateLimitHeaders: Record<string, string> = {
    "X-RateLimit-Limit": rateLimit.limit.toString(),
    "X-RateLimit-Remaining": rateLimit.remaining.toString(),
    "X-RateLimit-Reset": rateLimit.resetSeconds.toString()
  };

  if (!rateLimit.allowed) {
    return apiErrorResponse(
      "RATE_LIMIT_EXCEEDED",
      `Terlalu banyak permintaan peringkasan CV. Silakan tunggu ${rateLimit.resetSeconds} detik.`,
      429,
      undefined,
      {
        ...rateLimitHeaders,
        "Retry-After": rateLimit.resetSeconds.toString()
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiErrorResponse("INVALID_JSON", "Format permintaan harus berupa JSON valid.", 400, undefined, rateLimitHeaders);
  }

  const rawPayload = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const targetPages: 1 | 2 = rawPayload.targetPages === 2 ? 2 : 1;
  const lang: "id" | "en" = rawPayload.lang === "en" ? "en" : "id";
  const rawRatio = typeof rawPayload.targetReductionRatio === "number" ? rawPayload.targetReductionRatio : 0.25;
  const targetReductionRatio = Math.min(0.55, Math.max(0.15, rawRatio));
  const jobTitle = sanitizeString(rawPayload.jobTitle, 120) || undefined;

  const validation = validateAnalyzeRequest({
    resume: rawPayload.resume,
    job: { rawDescription: `condense resume to ${targetPages} A4 page`, jobTitle: jobTitle ?? "", companyName: "" }
  });

  if (!validation.success) {
    return apiErrorResponse(
      "VALIDATION_ERROR",
      "Data profil CV tidak valid untuk diringkas.",
      400,
      validation.errors,
      rateLimitHeaders
    );
  }

  try {
    const result = await condenseResumeWithAi(validation.data.resume, {
      targetPages,
      targetReductionRatio,
      lang,
      jobTitle
    });
    return apiSuccessResponse(result, 200, rateLimitHeaders);
  } catch (error) {
    console.error("[API_CONDENSE_ERROR]", error);
    return apiErrorResponse(
      "PROCESSING_ERROR",
      "Gagal memproses peringkasan CV. Silakan coba kembali.",
      500,
      undefined,
      rateLimitHeaders
    );
  }
}
