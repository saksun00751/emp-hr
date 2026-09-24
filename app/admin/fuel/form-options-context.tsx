"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FuelFormOptions } from "./form-options";

export interface FuelPermissions {
  receiptCreate: boolean;
  receiptUpdate: boolean;
  receiptDelete: boolean;
  issueCreate: boolean;
  issueUpdate: boolean;
  issueDelete: boolean;
  /** Transfers are governed by fuel_stock. */
  transferUpdate: boolean;
  transferDelete: boolean;
}

const Context = createContext<{ options: FuelFormOptions; can: FuelPermissions } | null>(null);

export function FuelFormProvider({
  options,
  can,
  children,
}: {
  options: FuelFormOptions;
  can: FuelPermissions;
  children: ReactNode;
}) {
  return <Context.Provider value={{ options, can }}>{children}</Context.Provider>;
}

export function useFuelForm() {
  const value = useContext(Context);
  if (!value) throw new Error("useFuelForm must be used inside FuelFormProvider");
  return value;
}
