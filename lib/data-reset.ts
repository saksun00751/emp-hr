import type { SupabaseClient } from "@supabase/supabase-js";
import { NotOwnerError } from "@/lib/admins";
import { getCurrentProfile, requiresPasswordChange } from "@/lib/auth";
import { getResetTarget } from "@/lib/data-reset-targets";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";

export interface StoredFile {
  bucket: string;
  path: string;
}

export interface ResetResult {
  counts: Record<string, number>;
  failedFiles: number;
}

interface StorageLike {
  from(bucket: string): { remove(paths: string[]): Promise<{ error: unknown }> };
}

/** Removes files after the rows are already gone; returns the ones that could not be removed. */
export async function removeResetFiles(storage: StorageLike, files: StoredFile[]): Promise<StoredFile[]> {
  const byBucket = new Map<string, string[]>();
  for (const file of files) byBucket.set(file.bucket, [...(byBucket.get(file.bucket) ?? []), file.path]);

  const failed: StoredFile[] = [];
  for (const [bucket, paths] of byBucket) {
    for (let start = 0; start < paths.length; start += 100) {
      const chunk = paths.slice(start, start + 100);
      let ok = false;
      try {
        ok = !(await storage.from(bucket).remove(chunk)).error;
      } catch {
        ok = false;
      }
      if (!ok) failed.push(...chunk.map((path) => ({ bucket, path })));
    }
  }
  return failed;
}

async function callReset(supabase: SupabaseClient, key: string, dryRun: boolean) {
  const profile = await getCurrentProfile(supabase);
  if (!profile || profile.role !== "owner" || requiresPasswordChange(profile)) throw new NotOwnerError();
  if (!getResetTarget(key)) throw new Error("ไม่พบเมนูที่ต้องการล้าง");

  const { data, error } = await supabase.rpc("reset_data", { p_target: key, p_dry_run: dryRun });
  if (error) throw new Error(`ล้างข้อมูลไม่สำเร็จ ไม่มีข้อมูลถูกลบ (${error.message})`);
  return data as { counts: Record<string, number>; files: StoredFile[]; log_id: number | null };
}

export async function previewReset(supabase: SupabaseClient, key: string): Promise<Record<string, number>> {
  return (await callReset(supabase, key, true)).counts;
}

export async function executeReset(supabase: SupabaseClient, key: string, confirmation: string): Promise<ResetResult> {
  if (confirmation.trim() !== getResetTarget(key)?.label) throw new Error("ข้อความยืนยันไม่ตรงกับชื่อเมนู");

  const result = await callReset(supabase, key, false);
  if (!result.files.length) return { counts: result.counts, failedFiles: 0 };

  const service = createServiceRoleSupabaseClient();
  const failed = await removeResetFiles(service.storage, result.files);
  if (failed.length) {
    const { error } = await service.from("data_reset_log").update({ failed_files: failed }).eq("id", result.log_id);
    if (error) console.error("data reset: could not record failed files", error, failed);
  }
  return { counts: result.counts, failedFiles: failed.length };
}
