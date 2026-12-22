import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { toSupplyError } from "./supply-errors";

/** Calls a `supply_*` Postgres function with the service-role client; maps its errors to Thai messages. */
export async function callSupplyRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await createServiceRoleSupabaseClient().rpc(fn, args);
  if (error) throw toSupplyError(error);
  return data as T;
}
