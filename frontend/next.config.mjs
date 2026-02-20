/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "**.worldlabs.ai" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  // Required for @sparkjsdev/spark: disables new URL() parsing in webpack so
  // the WASM asset URL is resolved correctly at runtime instead of build time.
  // See: https://github.com/sparkjsdev/spark-react-nextjs
  webpack: (config) => {
    config.module.parser = {
      ...config.module.parser,
      javascript: {
        ...config.module.parser?.javascript,
        url: false,
      },
    };
    return config;
  },
};

export default nextConfig;
