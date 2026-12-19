import { createServiceRoleSupabaseClient } from "./supabase/admin";
import { PAYSLIP_FILE_RULES, checkPayslipFile, type PayslipFileType } from "./payslip-send";

export interface StoredPayslipFile {
  path: string;
  fileType: PayslipFileType;
  mime: string;
  name: string;
}

export async function uploadPayslipFile(personId: string, payPeriod: string, file: File): Promise<StoredPayslipFile> {
  const problem = checkPayslipFile(file.type, file.size);
  if (problem) {
    throw new Error(problem);
  }
  const rule = PAYSLIP_FILE_RULES[file.type];

  const path = `${personId}/${payPeriod}-${crypto.randomUUID()}.${rule.extension}`;
  const { error } = await createServiceRoleSupabaseClient()
    .storage.from("payslips")
    .upload(path, file, { contentType: file.type, upsert: false });

  if (error) {
    throw new Error(error.message);
  }

  return { path, fileType: rule.fileType, mime: file.type, name: file.name || `payslip.${rule.extension}` };
}
