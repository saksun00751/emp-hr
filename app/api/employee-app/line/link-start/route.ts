import { requireEmployeeApp } from "@/lib/employee-app-auth";
import { buildAuthorizeUrl, requireLineConfig, signState } from "@/lib/line";
import { handleLineRouteError } from "@/lib/line-route";

export const runtime = "nodejs";

/** Starts linking the caller's LINE account: returns the LINE Login URL for the app to open. */
export async function POST(request: Request) {
  try {
    const personId = await requireEmployeeApp(request);
    const config = requireLineConfig();
    return Response.json({ data: { url: buildAuthorizeUrl(config, signState({ purpose: "link", personId })) } });
  } catch (error) {
    return handleLineRouteError(error);
  }
}
