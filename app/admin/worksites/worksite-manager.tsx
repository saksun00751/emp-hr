"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { Worksite } from "@/lib/worksites";
import type { Coordinates } from "@/lib/google-maps-url";
import { Button } from "@/components/ui/button";
import { retireWorksiteAction, saveWorksiteAction } from "./actions";
import { WorksiteForm, type Draft } from "./worksite-form";
import { WorksiteList } from "./worksite-list";
import type { MapFocus } from "./worksite-map";
import { GuideButton } from "@/app/admin/_components/guide-button";

// Leaflet touches `window` on import, so it must never render on the server.
const WorksiteMap = dynamic(() => import("./worksite-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-muted" />,
});

const DEFAULT_RADIUS = 100;

export function WorksiteManager({
  worksites,
  canCreate,
  canUpdate,
  canDelete,
}: {
  worksites: Worksite[];
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [retiring, startRetiring] = useTransition();
  // Bumped whenever the position changes, so a slow lookup can't overwrite it.
  const pickSequence = useRef(0);

  const radius = Number(draft?.radius) || DEFAULT_RADIUS;
  const draftPosition = draft?.position;
  const mapDraft = useMemo(
    () => (draftPosition ? { ...draftPosition, radiusMeters: radius } : null),
    [draftPosition, radius]
  );
  const editingId = draft?.id;
  const mapSites = useMemo(() => worksites.filter((w) => w.id !== editingId), [worksites, editingId]);

  function focusOn(worksite: Worksite) {
    setFocus({ latitude: worksite.latitude, longitude: worksite.longitude, radiusMeters: worksite.radiusMeters });
  }

  function select(id: string) {
    if (draft) return;
    const worksite = worksites.find((w) => w.id === id);
    if (!worksite) return;
    setSelectedId(id);
    focusOn(worksite);
  }

  function openForm(worksite: Worksite | null) {
    pickSequence.current++;
    setError(null);
    setDraft({
      id: worksite?.id ?? null,
      name: worksite?.name ?? "",
      position: worksite ? { latitude: worksite.latitude, longitude: worksite.longitude } : null,
      radius: String(worksite?.radiusMeters ?? DEFAULT_RADIUS),
      enforceRadius: worksite?.enforceRadius ?? true,
    });
    if (worksite) focusOn(worksite);
    else setSelectedId(null);
  }

  function closeForm() {
    pickSequence.current++;
    setDraft(null);
  }

  function update(patch: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...patch } : current));
  }

  function pickOnMap(latitude: number, longitude: number) {
    pickSequence.current++;
    update({ position: { latitude, longitude } });
  }

  function beginPick() {
    const ticket = ++pickSequence.current;
    return (position: Coordinates) => {
      if (ticket !== pickSequence.current) return;
      update({ position });
      setFocus({ ...position, radiusMeters: radius });
    };
  }

  function save() {
    if (!draft?.position) return;
    const { id, name, position, enforceRadius } = draft;
    startSaving(async () => {
      const result = await saveWorksiteAction(id, {
        name,
        ...position!,
        radiusMeters: Number(draft.radius),
        enforceRadius,
      });
      if (result.error) {
        setError(result.error);
        toast.error(result.error);
        return;
      }
      toast.success(result.notice);
      setSelectedId(result.id ?? null);
      closeForm();
    });
  }

  function retire(id: string) {
    startRetiring(async () => {
      const result = await retireWorksiteAction(id);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(result.notice);
      setSelectedId(null);
    });
  }

  return (
    <>
      <div className="admin-page-header">
        <div className="flex flex-col gap-2">
          <p className="admin-eyebrow">ไซต์งาน</p>
          <h1 className="text-3xl font-semibold tracking-tight">ไซต์งาน</h1>
          <p className="text-sm text-muted-foreground">ตำแหน่งและรัศมีสำหรับลงเวลาเข้า-ออกงานในแอปพนักงาน</p>
        </div>
        {canCreate && !draft && (
          <Button type="button" onClick={() => openForm(null)}>
            <Plus /> เพิ่มไซต์งาน
          </Button>
        )}
        <GuideButton guide="worksites" />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="order-2 lg:order-1">
          {draft ? (
            <WorksiteForm
              key={draft.id ?? "new"}
              draft={draft}
              saving={saving}
              error={error}
              onChange={update}
              beginPick={beginPick}
              onSubmit={save}
              onCancel={closeForm}
            />
          ) : (
            <WorksiteList
              worksites={worksites}
              selectedId={selectedId}
              canUpdate={canUpdate}
              canDelete={canDelete}
              retiring={retiring}
              onSelect={select}
              onEdit={openForm}
              onRetire={retire}
            />
          )}
        </div>
        <div className="admin-panel order-1 h-72 lg:sticky lg:top-4 lg:order-2 lg:h-[34rem]">
          <WorksiteMap
            sites={mapSites}
            selectedId={selectedId}
            draft={mapDraft}
            focus={focus}
            onSelect={select}
            onPick={draft ? pickOnMap : null}
          />
        </div>
      </div>
    </>
  );
}
