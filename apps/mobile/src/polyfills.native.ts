// Hermes has TextEncoder, BigInt and WebSocket, but no Web Crypto RNG and only a
// partial URL. @noble/* draws randomness from globalThis.crypto.getRandomValues.
import 'react-native-url-polyfill/auto';
import { getRandomValues } from 'expo-crypto';

const g = globalThis as unknown as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') g.crypto.getRandomValues = getRandomValues;
