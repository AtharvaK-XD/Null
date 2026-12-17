import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';

/**
 * Re-authenticate the person holding the phone. Required before allowing a
 * high-risk approval. Never reports success where it cannot actually check.
 */
export async function confirmWithBiometrics(reason: string): Promise<{ ok: boolean; message?: string }> {
  if (Platform.OS === 'web') return { ok: false, message: 'High-risk approvals need Face ID or a fingerprint. Use the phone app or the desktop.' };
  const [hw, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
  if (!hw || !enrolled) return { ok: false, message: 'Set up Face ID, Touch ID or a fingerprint on this phone first.' };
  const r = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Cancel', disableDeviceFallback: false });
  return r.success ? { ok: true } : { ok: false, message: r.error === 'user_cancel' ? 'Cancelled.' : 'Authentication failed.' };
}
