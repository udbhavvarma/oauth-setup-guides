/** @type {import('next').NextConfig} */
const nextConfig = {
  // Guides are read from disk at request time; make sure Vercel bundles them with the functions.
  outputFileTracingIncludes: { "/**": ["./data/guides/**/*.json"] },
};
export default nextConfig;
