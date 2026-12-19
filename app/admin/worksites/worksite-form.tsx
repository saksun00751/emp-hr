"use client";

import { useState } from "react";
import { LocateFixed } from "lucide-react";
import { MIN_RADIUS_METERS, MAX_RADIUS_METERS } from "@/lib/worksites";
import { isShortMapsLink, parseLocationText, type Coordinates } from "@/lib/google-maps-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { resolveShortLinkAction } from "./actions";

export interface Draft {
  id: string | null;
  name: string;
  position: Coordinates | null;
  radius: string;
  enforceRadius: boolean;
}

const UNREADABLE = "อ่านพิกัดจากข้อความนี้ไม่ได้ ลองคลิกตำแหน่งบนแผนที่แทน";

export function WorksiteForm({
  draft,
  saving,
  error,
  onChange,
  beginPick,
  onSubmit,
  onCancel,
}: {
  draft: Draft;
  saving: boolean;
  error: string | null;
  onChange: (patch: Partial<Draft>) => void;
  /** Starts a slow lookup; the returned function applies it unless superseded. */
  beginPick: () => (position: Coordinates) => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  async function applyText() {
    setLocationError(null);
    const apply = beginPick();
    let position = parseLocationText(text);
    if (!position && isShortMapsLink(text)) {
      setBusy(true);
      position = await resolveShortLinkAction(text).catch(() => null);
      setBusy(false);
    }
    if (position) apply(position);
    else setLocationError(UNREADABLE);
  }

  function locateMe() {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError("เบราว์เซอร์นี้ระบุตำแหน่งไม่ได้");
      return;
    }
    const apply = beginPick();
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setBusy(false);
        apply({ latitude: coords.latitude, longitude: coords.longitude });
      },
      () => {
        setBusy(false);
        setLocationError("ระบุตำแหน่งไม่ได้ ตรวจว่าอนุญาตให้เว็บใช้ตำแหน่งแล้ว");
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  return (
    <form
      className="admin-panel flex flex-col gap-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2 className="font-semibold">{draft.id ? "แก้ไขไซต์งาน" : "เพิ่มไซต์งาน"}</h2>

      <div className="flex flex-col gap-1">
        <Label htmlFor="worksite-name">ชื่อไซต์งาน</Label>
        <Input id="worksite-name" value={draft.name} onChange={(e) => onChange({ name: e.target.value })} required autoFocus />
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="worksite-location">ตำแหน่ง</Label>
        <div className="flex gap-2">
          <Input
            id="worksite-location"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void applyText();
            }}
            placeholder="วางพิกัดหรือลิงก์ Google Maps"
          />
          <Button type="button" variant="outline" onClick={applyText} disabled={busy || !text.trim()}>
            ใช้
          </Button>
        </div>
        <div className="text-xs text-muted-foreground">
          <p>ตัวอย่างที่วางได้</p>
          <ul className="list-disc pl-4 break-all">
            <li>https://www.google.com/maps/@13.7563,100.5018,17z</li>
            <li>https://maps.app.goo.gl/AbCdEf123 (ลิงก์แชร์จากมือถือ)</li>
            <li>13.7563, 100.5018</li>
          </ul>
        </div>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={locateMe} disabled={busy}>
          <LocateFixed /> ตำแหน่งของฉัน
        </Button>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {busy
            ? "กำลังค้นหาตำแหน่ง..."
            : draft.position
              ? `${draft.position.latitude.toFixed(6)}, ${draft.position.longitude.toFixed(6)} — ลากหมุดเพื่อปรับได้`
              : "ยังไม่ได้ปักหมุด คลิกบนแผนที่ได้เลย"}
        </p>
        {locationError && (
          <p role="alert" className="text-sm text-destructive">
            {locationError}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="worksite-radius">รัศมี (เมตร)</Label>
        <div className="flex items-center gap-3">
          <input
            type="range"
            aria-label="ปรับรัศมี"
            className="flex-1 accent-primary"
            min={MIN_RADIUS_METERS}
            max={MAX_RADIUS_METERS}
            step={10}
            value={Number(draft.radius) || MIN_RADIUS_METERS}
            onChange={(e) => onChange({ radius: e.target.value })}
          />
          <Input
            id="worksite-radius"
            type="number"
            className="w-24"
            min={MIN_RADIUS_METERS}
            max={MAX_RADIUS_METERS}
            value={draft.radius}
            onChange={(e) => onChange({ radius: e.target.value })}
            required
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="worksite-enforce">บังคับให้อยู่ในรัศมี</Label>
        <Switch id="worksite-enforce" checked={draft.enforceRadius} onCheckedChange={(checked) => onChange({ enforceRadius: checked })} />
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={saving || busy || !draft.position}>
          {saving ? "กำลังบันทึก..." : "บันทึก"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
          ยกเลิก
        </Button>
      </div>
    </form>
  );
}
