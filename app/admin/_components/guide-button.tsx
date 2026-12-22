import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { GUIDES, type Guide, type GuideKey } from "./guides";

const PERMISSION_NOTE = "ปุ่มจัดการจะแสดงตามสิทธิ์ของคุณ ถ้าไม่เห็นปุ่มหรือทำรายการไม่ได้ ให้ติดต่อเจ้าของระบบ";

/** The "คู่มือ" button placed last in a page header; the text lives in ./guides. */
export function GuideButton({ guide }: { guide: GuideKey }) {
  const { title, note = PERMISSION_NOTE, sections }: Guide = GUIDES[guide];

  return (
    <Dialog>
      <DialogTrigger render={<Button type="button" variant="outline" className="self-start sm:self-auto" />}>
        <BookOpen /> คู่มือ
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-primary/15 px-5 py-5 pr-12 sm:px-7">
          <DialogTitle className="text-xl">{title}</DialogTitle>
          <DialogDescription>{note}</DialogDescription>
        </DialogHeader>
        <div className="space-y-6 overflow-y-auto px-5 py-6 text-left sm:px-7">
          {sections.map(([heading, items]) => (
            <section key={heading}>
              <h3 className="mb-2 font-semibold">{heading}</h3>
              <ul className="list-disc space-y-1.5 pl-5 leading-6">
                {items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
