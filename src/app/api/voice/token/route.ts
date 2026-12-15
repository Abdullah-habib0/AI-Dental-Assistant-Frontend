import { backendFetch } from "@/lib/backend";
import { isSameSite } from "@/lib/chat-proxy";
import { getAccessToken } from "@/lib/session";

export async function POST(request: Request) {
  if (!isSameSite(request)) return new Response(null, { status: 403 });
  if (process.env.NEXT_PUBLIC_VOICE_ENABLED !== "true") return new Response(null, { status: 503 });

  try {
    const tokenForBackend = await getAccessToken();
    const response = await backendFetch("/voice/token", { method: "POST", token: tokenForBackend });
    if (!response.ok) return new Response(null, { status: response.status });
    const { url, token, max_seconds } = await response.json();
    return Response.json({ url, token, max_seconds }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new Response(null, { status: 503 });
  }
}
