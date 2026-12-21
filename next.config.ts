import type { NextConfig } from 'next';

const redirectDomain = process.env.NEXT_PUBLIC_FIREBASE_REDIRECT_AUTH_DOMAIN;
const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const redirectHost = redirectDomain && /^[a-z0-9.-]+$/.test(redirectDomain) && projectId && /^[a-z0-9-]+$/.test(projectId)
  ? [{type:'host' as const,value:redirectDomain.replaceAll('.', '\\.')}]
  : undefined;

const config: NextConfig = {
  distDir: process.env.QA_NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  outputFileTracingIncludes: {
    '/api/artbooks/**/*': ['./src/modules/digital-artbook/assets/*.ttf'],
    '/api/learning-king-beta': ['./src/modules/learning-king/demo/**/*'],
    '/api/region-quest/beta': ['./src/modules/region-quest/continuous/**/*', './src/modules/region-quest/prototype/assets/player.png', './src/modules/region-quest/prototype/assets/guide.png'],
  },
  // jwks-rsa loads ESM-only jose from CommonJS. Bundle this chain so serverless
  // runtimes with require(ESM) disabled can load Firebase Auth without downgrades.
  transpilePackages: ['firebase-admin', 'jwks-rsa', 'jose'],
  // The user guide moved into the blog (2026-11-18). Column-style guides went to the tips section.
  async redirects() {
    const tips = ['ai-classroom-guide', 'edutech-tools-comparison', 'homework-feedback-tips', 'class-management-ideas', 'student-portfolio', 'padlet-classcard-alternative'];
    return [
      {source: '/guide', destination: '/blog/manual', permanent: true},
      ...tips.map(slug => ({source: `/guide/${slug}`, destination: `/blog/tips/${slug}`, permanent: true})),
      {source: '/guide/:slug', destination: '/blog/manual/:slug', permanent: true},
    ];
  },
  // Firebase's redirect helper must run on the same origin as the login page.
  async rewrites() {
    if(!redirectHost)return [];
    const firebaseHost=`https://${projectId}.firebaseapp.com`;
    return [
      {source:'/__/auth/:path*',destination:`${firebaseHost}/__/auth/:path*`,has:redirectHost},
      {source:'/__/firebase/init.json',destination:`${firebaseHost}/__/firebase/init.json`,has:redirectHost},
    ];
  },
  async headers() {
    return [{source:'/:path*',headers:[
      {key:'X-Content-Type-Options',value:'nosniff'},
      {key:'X-Frame-Options',value:'DENY'},
      {key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},
      {key:'Permissions-Policy',value:'camera=(self), microphone=(self), geolocation=()'}
    ]},
      // Override DENY only on the Firebase helper iframe, on the configured host.
      ...(redirectHost?[{source:'/__/auth/iframe',has:redirectHost,headers:[{key:'X-Frame-Options',value:'SAMEORIGIN'}]}]:[]),
      ...['/my-space/v1/:path*', '/my-space/v2/:path*', '/my-space/v3/:path*', '/my-space/v4/:path*', '/my-space/v5/:path*', '/my-space/v6/:path*', '/my-space/seahorse/v1/:path*'].map(source => ({source, headers:[{key:'Cache-Control',value:'public,max-age=31536000,immutable'}]})), ...['/gallery/moa-art-screen-v1.png', '/gallery/oak-art-frame-v1.png'].map(source => ({source, headers: [{key: 'Cache-Control', value: 'public,max-age=31536000,immutable'}]}))];
  }
};
export default config;
