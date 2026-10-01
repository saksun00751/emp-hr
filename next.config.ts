import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Payslip uploads go through a server action; PDFs may be up to 10 MB
      // (+ multipart overhead). The default limit is 1 MB.
      bodySizeLimit: "11mb",
    },
  },
};

export default nextConfig;
