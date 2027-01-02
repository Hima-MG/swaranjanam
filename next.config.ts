import type { NextConfig } from "next";

const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    // Course thumbnails uploaded through the teacher dashboard.
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: cloudName ? `/${cloudName}/image/upload/**` : "/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // No other site may show these pages in a frame (clickjacking). Firebase's
        // sign-in helper pages (/__/auth/*) are framed by design and are left out.
        source: "/((?!__/auth/).*)",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        // The service worker must always be fetched fresh so updates reach installed apps.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
  async rewrites() {
    // Firebase's sign-in helper pages served from this site, so Google sign-in
    // can redirect within the site (used by the installed iPhone app, where a
    // popup cannot work and Safari blocks storage on firebaseapp.com).
    const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
    if (!authDomain) return [];
    return [
      { source: "/__/auth/:path*", destination: `https://${authDomain}/__/auth/:path*` },
    ];
  },
  async redirects() {
    // The teacher area used to live at /admin.
    return [
      // Courses and fees live in one section of the homepage; course pages stay at /courses/<slug>.
      { source: "/courses", destination: "/#courses", permanent: false },
      { source: "/admin", destination: "/teacher", permanent: false },
      { source: "/admin/:path*", destination: "/teacher", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
