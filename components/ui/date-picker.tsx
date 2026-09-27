"use client";

import { th } from "date-fns/locale";
import { CalendarDays } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

function parseDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function toValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function displayDate(value: string): string {
  const date = parseDate(value);
  return date
    ? new Intl.DateTimeFormat("th-TH", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(date)
    : "เลือกวันที่";
}

interface DatePickerProps {
  id?: string;
  name: string;
  defaultValue?: string | null;
  required?: boolean;
}

export function DatePicker({
  id,
  name,
  defaultValue = "",
  required = false,
}: DatePickerProps) {
  const initialValue = defaultValue ?? "";
  const today = useMemo(() => new Date(), []);
  const initialDate = parseDate(initialValue);
  const [value, setValue] = useState(initialValue);
  const [month, setMonth] = useState(initialDate ?? today);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const form = containerRef.current?.closest("form");
    if (!form) return;
    const reset = () => {
      setValue(initialValue);
      setMonth(parseDate(initialValue) ?? today);
      setOpen(false);
    };
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [initialValue, today]);

  return (
    <div ref={containerRef}>
      <input type="hidden" name={name} value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              id={id}
              type="button"
              variant="outline"
              aria-required={required}
              className="h-auto w-full justify-between px-3 py-2 font-normal"
            />
          }
        >
          <span className={value ? "" : "text-muted-foreground"}>
            {displayDate(value)}
          </span>
          <CalendarDays className="text-muted-foreground" />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0">
          <Calendar
            mode="single"
            locale={th}
            selected={parseDate(value)}
            month={month}
            onMonthChange={setMonth}
            captionLayout="dropdown"
            startMonth={new Date(today.getFullYear() - 100, 0)}
            endMonth={new Date(today.getFullYear() + 20, 11)}
            formatters={{
              formatYearDropdown: (date) => String(date.getFullYear() + 543),
            }}
            onSelect={(date) => {
              if (!date) return;
              setValue(toValue(date));
              setOpen(false);
            }}
          />
          <div className="flex items-center justify-between border-t px-3 py-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={required}
              onClick={() => {
                setValue("");
                setOpen(false);
              }}
            >
              ล้างค่า
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setValue(toValue(today));
                setMonth(today);
                setOpen(false);
              }}
            >
              วันนี้
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
