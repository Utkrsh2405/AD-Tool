/** @type {import('next').NextConfig} */
const nextConfig = {
  // Use NEXT_DIST_DIR=.next-build for `next build` so it never clobbers a running `next dev` (.next).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["ioredis", "bullmq", "pdfkit", "fontkit", "exceljs"],
};
export default nextConfig;

