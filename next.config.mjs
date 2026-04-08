const distDir =
  process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "production" ? ".next/prod" : ".next/dev");

/** @type {import('next').NextConfig} */
const nextConfig = {
  distDir,
  reactStrictMode: true,
  experimental: {
    devtoolSegmentExplorer: false,
  },
};

export default nextConfig;
