import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Payslip uploads go through a server action; PDFs may be up to 10 MB
      // (+ multipart overhead). The default limit is 1 MB.
      // Vehicle photos (10 MB) fit the same limit.
      bodySizeLimit: "11mb",
    },
  },
};

export default nextConfig;
