import { normalizeEmployeePhone } from "./employee-input-validation";

/** An Owner/Admin's optional Contact Phone: blank means none. */
export function normalizeContactPhone(input: string | null | undefined): string | null {
  return input?.trim() ? normalizeEmployeePhone(input) : null;
}
