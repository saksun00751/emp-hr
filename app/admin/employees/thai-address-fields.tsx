"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ThaiProvince } from "@/lib/thai-addresses";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

interface ThaiAddressFieldsProps {
  addresses: ThaiProvince[];
  initialTambon?: string | null;
  initialAmphoe?: string | null;
  initialProvince?: string | null;
  initialPostalCode?: string | null;
}

export function ThaiAddressFields({
  addresses,
  initialTambon = "",
  initialAmphoe = "",
  initialProvince = "",
  initialPostalCode = "",
}: ThaiAddressFieldsProps) {
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [provinceName, setProvinceName] = useState(initialProvince ?? "");
  const [districtName, setDistrictName] = useState(initialAmphoe ?? "");
  const [subdistrictName, setSubdistrictName] = useState(initialTambon ?? "");
  const [postalCode, setPostalCode] = useState(initialPostalCode ?? "");

  const province = useMemo(
    () => addresses.find((item) => item.name === provinceName),
    [addresses, provinceName]
  );
  const district = useMemo(
    () => province?.districts.find((item) => item.name === districtName),
    [province, districtName]
  );

  useEffect(() => {
    const form = containerRef.current?.closest("form");
    if (!form) return;

    const resetAddress = () => {
      setProvinceName(initialProvince ?? "");
      setDistrictName(initialAmphoe ?? "");
      setSubdistrictName(initialTambon ?? "");
      setPostalCode(initialPostalCode ?? "");
    };

    form.addEventListener("reset", resetAddress);
    return () => form.removeEventListener("reset", resetAddress);
  }, [initialAmphoe, initialPostalCode, initialProvince, initialTambon]);

  const hasLegacyProvince =
    provinceName && !addresses.some((item) => item.name === provinceName);
  const hasLegacyDistrict =
    districtName && !province?.districts.some((item) => item.name === districtName);
  const hasLegacySubdistrict =
    subdistrictName &&
    !district?.subdistricts.some((item) => item.name === subdistrictName);

  return (
    <div ref={containerRef} className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-province`}>จังหวัด</Label>
        <NativeSelect
          id={`${id}-province`}
          name="addressProvince"
          value={provinceName}

          onChange={(event) => {
            setProvinceName(event.target.value);
            setDistrictName("");
            setSubdistrictName("");
            setPostalCode("");
          }}
        >
          <NativeSelectOption value="">เลือกจังหวัด</NativeSelectOption>
          {hasLegacyProvince && <NativeSelectOption value={provinceName}>{provinceName}</NativeSelectOption>}
          {addresses.map((item) => (
            <NativeSelectOption key={item.name} value={item.name}>{item.name}</NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-district`}>อำเภอ/เขต</Label>
        <NativeSelect
          id={`${id}-district`}
          name="addressAmphoe"
          value={districtName}
          disabled={!provinceName}

          onChange={(event) => {
            setDistrictName(event.target.value);
            setSubdistrictName("");
            setPostalCode("");
          }}
        >
          <NativeSelectOption value="">เลือกอำเภอ/เขต</NativeSelectOption>
          {hasLegacyDistrict && <NativeSelectOption value={districtName}>{districtName}</NativeSelectOption>}
          {province?.districts.map((item) => (
            <NativeSelectOption key={item.name} value={item.name}>{item.name}</NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-subdistrict`}>ตำบล/แขวง</Label>
        <NativeSelect
          id={`${id}-subdistrict`}
          name="addressTambon"
          value={subdistrictName}
          disabled={!districtName}

          onChange={(event) => {
            const nextName = event.target.value;
            const subdistrict = district?.subdistricts.find(
              (item) => item.name === nextName
            );
            setSubdistrictName(nextName);
            setPostalCode(subdistrict?.postalCode ?? "");
          }}
        >
          <NativeSelectOption value="">เลือกตำบล/แขวง</NativeSelectOption>
          {hasLegacySubdistrict && (
            <NativeSelectOption value={subdistrictName}>{subdistrictName}</NativeSelectOption>
          )}
          {district?.subdistricts.map((item) => (
            <NativeSelectOption key={item.name} value={item.name}>{item.name}</NativeSelectOption>
          ))}
        </NativeSelect>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-postal-code`}>รหัสไปรษณีย์</Label>
        <NativeSelect
          id={`${id}-postal-code`}
          name="addressPostalCode"
          value={postalCode}
          disabled={!subdistrictName}

          onChange={(event) => setPostalCode(event.target.value)}
        >
          <NativeSelectOption value="">เลือกรหัสไปรษณีย์</NativeSelectOption>
          {postalCode && <NativeSelectOption value={postalCode}>{postalCode}</NativeSelectOption>}
        </NativeSelect>
      </div>
    </div>
  );
}
