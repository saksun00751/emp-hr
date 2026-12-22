"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { vehiclePhotoProblem, VEHICLE_PHOTO_TYPES } from "@/lib/vehicle-photo-rules";

/**
 * The photo input of the add and edit forms. A bad file is blocked here:
 * one over the Server Action body limit would never reach the server's own check.
 */
export function VehiclePhotoField({ id, photoUrl }: { id: string; photoUrl?: string }) {
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{photoUrl ? "เปลี่ยนรูปรถ" : "รูปรถ"}</Label>
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimizable */}
      {photoUrl && <img src={photoUrl} alt="รูปรถปัจจุบัน" className="h-24 w-36 rounded-md border object-cover" />}
      <Input
        id={id}
        name="photo"
        type="file"
        accept={VEHICLE_PHOTO_TYPES.join(",")}
        aria-describedby={`${id}-hint`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          const next = file ? vehiclePhotoProblem(file) : null;
          event.target.setCustomValidity(next ?? "");
          setProblem(next);
        }}
      />
      <p id={`${id}-hint`} className={problem ? "text-xs text-red-600 dark:text-red-400" : "text-xs text-muted-foreground"}>
        {problem ?? "JPG, PNG หรือ WEBP ไม่เกิน 10 MB"}
      </p>
      {photoUrl && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="removePhoto" /> ลบรูป (ถ้าไม่ได้เลือกรูปใหม่)
        </label>
      )}
    </div>
  );
}
