import { isoToBangkokLocal } from "@/lib/attendance-admin";

const litresFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateTimeFormat = new Intl.DateTimeFormat("th-TH", {
  timeZone: "Asia/Bangkok",
  day: "numeric",
  month: "short",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const meterFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 2 });

export const fmtMeter = (value: number) => meterFormat.format(value);
export const fmtLitres = (value: number) => litresFormat.format(value);
export const fmtBaht = (value: number) => litresFormat.format(value);
export const fmtDateTime = (iso: string) => dateTimeFormat.format(new Date(iso));
export const toLocalInput = (iso: string) => isoToBangkokLocal(iso);
export const nowLocalInput = () => isoToBangkokLocal(new Date().toISOString());
