// Metro for a pnpm monorepo. Workspace packages ship TypeScript source; Expo's
// default config already follows pnpm symlinks and watches the workspace root.
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// React must be a single copy: @null/scene (shared with the desktop app) has
// its own dev copy of react/react-dom, and React Native requires the exact
// version it was built against. Resolve these from this app, whoever imports them.
const SINGLETONS = ['react', 'react-dom', 'react-native', 'react-native-web'];
const origin = path.join(__dirname, 'index.ts');
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  const pinned = SINGLETONS.some((s) => name === s || name.startsWith(`${s}/`));
  const next = upstream ?? ctx.resolveRequest;
  return next(pinned ? { ...ctx, originModulePath: origin } : ctx, name, platform);
};

module.exports = config;
