import { buildAuthorizeUrl, requireLineConfig, signState } from "@/lib/line";
import { handleLineRouteError } from "@/lib/line-route";

export const runtime = "nodejs";

/** Starts "sign in with LINE" (no token needed): returns the LINE Login URL for the app to open. */
export async function POST() {
  try {
    const config = requireLineConfig();
    return Response.json({ data: { url: buildAuthorizeUrl(config, signState({ purpose: "login" })) } });
  } catch (error) {
    return handleLineRouteError(error);
  }
}
