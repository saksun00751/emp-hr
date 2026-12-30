import { unlinkTelegramAction } from "./telegram-actions";
import { Button } from "@/components/ui/button";

export function TelegramCard({ telegramUserId }: { telegramUserId: string | null }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
      <div>
        <h2 className="text-sm font-semibold">อนุมัติผ่าน Telegram</h2>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          {telegramUserId
            ? `เชื่อมแล้ว (Telegram ID ${telegramUserId})`
            : "ยังไม่ได้เชื่อม ทักแชตส่วนตัวกับบอตแจ้งเตือนแล้วพิมพ์ /start"}
        </p>
      </div>
      {telegramUserId && (
        <form action={unlinkTelegramAction}>
          <Button type="submit" variant="outline">ยกเลิกการเชื่อม</Button>
        </form>
      )}
    </div>
  );
}
