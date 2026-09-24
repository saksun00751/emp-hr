import { FuelError } from "./errors";

/** Error raised by the Employee App fuel rules; `status` is the HTTP status. */
export class AppFuelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: 400 | 403 | 422 = 422
  ) {
    super(message);
    this.name = "AppFuelError";
  }
}

/** Maps a service-layer error to `{ status, code, message }`, or null when it is unexpected. */
export function toAppFuelResponse(error: unknown): { status: number; code: string; message: string } | null {
  if (error instanceof AppFuelError) {
    return { status: error.status, code: error.code, message: error.message };
  }
  if (error instanceof FuelError) {
    return { status: 422, code: error.code, message: error.message };
  }
  return null;
}
