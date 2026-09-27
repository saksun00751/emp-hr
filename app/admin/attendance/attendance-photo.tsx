"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/**
 * Clock In/Out photo thumbnail; opens a large preview in a dialog.
 * `url` is a short-lived signed URL (private bucket) — rendered with a plain
 * <img>, since Next's image optimizer can't cache per-request signed URLs.
 */
export function AttendancePhoto({
  url,
  title,
  subtitle,
  mapUrl,
}: {
  url: string;
  title: string;
  subtitle: string;
  mapUrl: string;
}) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <button
            type="button"
            className="shrink-0 overflow-hidden rounded-lg border bg-muted transition hover:ring-2 hover:ring-primary focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
            aria-label={`ดูรูป ${title}`}
          />
        }
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        <img src={url} alt={title} className="size-14 object-cover" loading="lazy" />
      </DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
        <img src={url} alt={title} className="max-h-[70vh] w-full rounded-lg bg-muted object-contain" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>{subtitle}</span>
          <span className="flex gap-3">
            <a href={mapUrl} target="_blank" rel="noopener noreferrer" className="underline">
              ดูตำแหน่งบนแผนที่
            </a>
            <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
              เปิดรูปต้นฉบับ
            </a>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
