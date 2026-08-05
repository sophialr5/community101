import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Google's OAuth `picture` claim, used as User.image (architecture.md Data layer)
    remotePatterns: [
      {
        protocol: "https",
        hostname: "lh3.googleusercontent.com",
        port: "",
        pathname: "/**",
        search: "",
      },
    ],
  },
};

export default nextConfig;
