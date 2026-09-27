"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, KeyRound, RefreshCw, Smartphone, UserRoundPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  MAX_APP_PASSWORD_BYTES,
  MAX_EMPLOYEE_NAME_LENGTH,
  MIN_APP_PASSWORD_LENGTH,
  normalizeEmployeePhone,
  validateEmployeeName,
  validateTemporaryAppPassword,
} from "@/lib/employee-input-validation";
import {
  createQuickEmployeeUserAction,
  type EmployeesActionState,
} from "./actions";

const initialState: EmployeesActionState = {};
const PASSWORD_CHARACTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
type QuickUserField = "firstName" | "lastName" | "phone" | "appPassword";
type QuickUserErrors = Partial<Record<QuickUserField, string>>;

function validationMessage(callback: () => unknown) {
  try {
    callback();
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง";
  }
}

function validateQuickUserField(field: QuickUserField, value: string) {
  if (field === "firstName") {
    return validationMessage(() => validateEmployeeName(value, "ชื่อ"));
  }
  if (field === "lastName") {
    return validationMessage(() => validateEmployeeName(value, "นามสกุล"));
  }
  if (field === "phone") {
    return validationMessage(() => normalizeEmployeePhone(value));
  }
  return validationMessage(() => validateTemporaryAppPassword(value));
}

function generateTemporaryPassword() {
  const randomValues = new Uint32Array(10);
  crypto.getRandomValues(randomValues);
  return Array.from(
    randomValues,
    (value) => PASSWORD_CHARACTERS[value % PASSWORD_CHARACTERS.length]
  ).join("");
}

export function QuickCreateUserForm() {
  const [open, setOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<QuickUserErrors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(
    createQuickEmployeeUserAction,
    initialState
  );

  useEffect(() => {
    if (state.notice) {
      toast.success(state.notice);
      formRef.current?.reset();
      queueMicrotask(() => {
        setPassword("");
        setShowPassword(false);
        setFieldErrors({});
        setOpen(false);
      });
    } else if (state.error) {
      toast.error(state.error);
    }
  }, [state.notice, state.error]);

  const validateField = (field: QuickUserField, value: string) => {
    const message = validateQuickUserField(field, value);
    setFieldErrors((current) => ({ ...current, [field]: message }));
    return !message;
  };

  const validateForm = (form: HTMLFormElement) => {
    const formData = new FormData(form);
    const nextErrors: QuickUserErrors = {};

    (["firstName", "lastName", "phone", "appPassword"] as const).forEach(
      (field) => {
        const message = validateQuickUserField(
          field,
          formData.get(field)?.toString() ?? ""
        );
        if (message) nextErrors[field] = message;
      }
    );

    setFieldErrors(nextErrors);
    const firstInvalidField = Object.keys(nextErrors)[0] as QuickUserField | undefined;
    if (firstInvalidField) {
      const input = form.elements.namedItem(firstInvalidField);
      if (input instanceof HTMLElement) input.focus();
      return false;
    }
    return true;
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setPassword("");
          setShowPassword(false);
          setFieldErrors({});
        }
      }}
    >
      <DialogTrigger
        render={
          <Button>
            <UserRoundPlus /> สร้าง User แบบเร็ว
          </Button>
        }
      />
      <DialogContent className="overflow-hidden p-0 sm:max-w-lg">
        <div className="border-b border-primary/15 bg-primary/[0.06] px-5 py-5 pr-12 sm:px-6">
          <DialogHeader>
            <div className="mb-1 flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <KeyRound className="size-5" />
            </div>
            <DialogTitle className="text-xl">สร้าง User สำหรับเข้าแอป</DialogTitle>
            <DialogDescription className="max-w-md leading-6">
              กรอกเฉพาะข้อมูลที่จำเป็นก่อน รายละเอียดพนักงาน แผนก และตำแหน่ง สามารถเพิ่มภายหลังได้
            </DialogDescription>
          </DialogHeader>
        </div>

        <form
          ref={formRef}
          action={action}
          className="contents"
          noValidate
          onSubmit={(event) => {
            if (!validateForm(event.currentTarget)) event.preventDefault();
          }}
        >
          <div className="space-y-5 px-5 py-2 sm:px-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="quick-first-name">ชื่อ</Label>
                <Input
                  id="quick-first-name"
                  name="firstName"
                  autoComplete="given-name"
                  placeholder="เช่น สมชาย"
                  maxLength={MAX_EMPLOYEE_NAME_LENGTH}
                  aria-invalid={Boolean(fieldErrors.firstName)}
                  aria-describedby={fieldErrors.firstName ? "quick-first-name-error" : undefined}
                  onBlur={(event) => validateField("firstName", event.currentTarget.value)}
                  required
                  autoFocus
                />
                {fieldErrors.firstName && (
                  <p id="quick-first-name-error" className="text-xs text-destructive">
                    {fieldErrors.firstName}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="quick-last-name">นามสกุล</Label>
                <Input
                  id="quick-last-name"
                  name="lastName"
                  autoComplete="family-name"
                  placeholder="เช่น ใจดี"
                  maxLength={MAX_EMPLOYEE_NAME_LENGTH}
                  aria-invalid={Boolean(fieldErrors.lastName)}
                  aria-describedby={fieldErrors.lastName ? "quick-last-name-error" : undefined}
                  onBlur={(event) => validateField("lastName", event.currentTarget.value)}
                  required
                />
                {fieldErrors.lastName && (
                  <p id="quick-last-name-error" className="text-xs text-destructive">
                    {fieldErrors.lastName}
                  </p>
                )}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="quick-phone">เบอร์โทรศัพท์</Label>
              <div className="relative">
                <Smartphone className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="quick-phone"
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="0812345678"
                  className="pl-9"
                  pattern="0[0-9]{9}"
                  minLength={10}
                  maxLength={10}
                  title="กรอกเบอร์โทรศัพท์ 10 หลัก"
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? "quick-phone-help quick-phone-error" : "quick-phone-help"}
                  onInput={(event) => {
                    event.currentTarget.value = event.currentTarget.value
                      .replace(/\D/g, "")
                      .slice(0, 10);
                    if (fieldErrors.phone) {
                      setFieldErrors((current) => ({ ...current, phone: undefined }));
                    }
                  }}
                  onBlur={(event) => validateField("phone", event.currentTarget.value)}
                  required
                />
              </div>
              <p id="quick-phone-help" className="text-xs leading-5 text-muted-foreground">
                ระบบจะใช้เบอร์โทร 10 หลักนี้เป็นชื่อผู้ใช้สำหรับล็อกอิน
              </p>
              {fieldErrors.phone && (
                <p id="quick-phone-error" className="text-xs text-destructive">
                  {fieldErrors.phone}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="quick-password">รหัสผ่านชั่วคราว</Label>
                <button
                  type="button"
                  onClick={() => {
                    setPassword(generateTemporaryPassword());
                    setFieldErrors((current) => ({ ...current, appPassword: undefined }));
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary transition-colors hover:text-primary/75"
                >
                  <RefreshCw className="size-3.5" /> สุ่มรหัสผ่าน
                </button>
              </div>
              <div className="relative">
                <Input
                  id="quick-password"
                  name="appPassword"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  placeholder="อย่างน้อย 6 ตัวอักษร"
                  className="pr-11"
                  minLength={MIN_APP_PASSWORD_LENGTH}
                  maxLength={MAX_APP_PASSWORD_BYTES}
                  aria-invalid={Boolean(fieldErrors.appPassword)}
                  aria-describedby={fieldErrors.appPassword ? "quick-password-help quick-password-error" : "quick-password-help"}
                  onBlur={(event) => validateField("appPassword", event.currentTarget.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground md:size-7"
                  aria-label={showPassword ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p id="quick-password-help" className="text-xs leading-5 text-muted-foreground">
                อย่างน้อย {MIN_APP_PASSWORD_LENGTH} ตัวอักษร ไม่เกิน {MAX_APP_PASSWORD_BYTES} ไบต์ และต้องเปลี่ยนหลังเข้าแอปครั้งแรก
              </p>
              {fieldErrors.appPassword && (
                <p id="quick-password-error" className="text-xs text-destructive">
                  {fieldErrors.appPassword}
                </p>
              )}
            </div>

            {state.error && (
              <p
                role="alert"
                className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {state.error}
              </p>
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 px-5 sm:px-6">
            <DialogClose render={<Button type="button" variant="outline" />}>
              ยกเลิก
            </DialogClose>
            <Button type="submit" disabled={pending}>
              <UserRoundPlus />
              {pending ? "กำลังสร้าง User..." : "สร้าง User"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
