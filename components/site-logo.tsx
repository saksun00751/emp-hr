import Image from "next/image";

export function SiteLogo({ logoUrl, name, size = 40 }: { logoUrl: string | null; name: string; size?: number }) {
  if (logoUrl) {
    return <Image src={logoUrl} alt={`โลโก้ ${name}`} width={size} height={size} unoptimized className="shrink-0 rounded-xl object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <span className="grid shrink-0 place-items-center rounded-xl bg-primary font-bold text-primary-foreground" style={{ width: size, height: size }} aria-hidden="true">
      {name.trim().slice(0, 2).toUpperCase() || "HR"}
    </span>
  );
}
