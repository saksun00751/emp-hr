import { fetchProfileForCode, findPersonByLineUser, createLoginCode, linkPerson, LineError, requireLineConfig, verifyState } from "@/lib/line";
import { appDeepLink, returnToAppPage } from "@/lib/line-route";

export const runtime = "nodejs";

/**
 * LINE Login redirects the phone's browser here (register `<APP_PUBLIC_BASE_URL>/api/line/callback` in the LINE
 * console). The signed `state` says whether this is linking an account or signing in; either way the page ends
 * by handing the result back to the app through its `vconnect://line/...` link.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  let purpose: "link" | "login" = "link";
  try {
    const state = verifyState(params.get("state"));
    purpose = state.purpose;

    // The user pressed cancel on LINE's consent screen, or LINE refused.
    if (params.get("error") || !params.get("code")) throw new LineError("line_failed", "ยกเลิกการเชื่อมต่อ LINE");

    const profile = await fetchProfileForCode(requireLineConfig(), params.get("code")!);

    if (state.purpose === "link") {
      await linkPerson(state.personId, profile);
      return returnToAppPage(appDeepLink("linked", { status: "ok" }), "เชื่อมต่อ LINE สำเร็จ", "บัญชี LINE ของคุณเชื่อมกับ V-Connect แล้ว", true);
    }

    const personId = await findPersonByLineUser(profile.userId);
    if (!personId) {
      return returnToAppPage(
        appDeepLink("login", { error: "not_linked" }),
        "ยังไม่ได้เชื่อมต่อ LINE",
        "บัญชี LINE นี้ยังไม่ได้เชื่อมกับพนักงาน กรุณาเข้าสู่ระบบด้วยเบอร์โทรศัพท์ แล้วเชื่อมต่อ LINE ที่หน้าโปรไฟล์",
        false,
      );
    }
    return returnToAppPage(appDeepLink("login", { code: await createLoginCode(personId) }), "เข้าสู่ระบบด้วย LINE สำเร็จ", "กำลังกลับไปที่แอป", true);
  } catch (error) {
    const message = error instanceof LineError ? error.message : "เกิดข้อผิดพลาด กรุณาลองใหม่";
    if (!(error instanceof LineError)) console.error("LINE callback failed", error);
    const link = purpose === "login" ? appDeepLink("login", { error: "failed", message }) : appDeepLink("linked", { status: "error", message });
    return returnToAppPage(link, "เชื่อมต่อ LINE ไม่สำเร็จ", message, false);
  }
}
