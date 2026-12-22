import { permanentRedirect } from "next/navigation";

/** The old Settings tab was merged into the Stock tab; keep old bookmarks working. */
export default function SupplySettingsRedirect() {
  permanentRedirect("/admin/supplies/stock");
}
