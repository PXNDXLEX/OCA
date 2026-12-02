import { Capacitor, registerPlugin } from '@capacitor/core';

export type OrientationMode = 'sensor' | 'landscape' | 'portrait';

interface AppOrientationNative {
  setMode(options: { mode: OrientationMode }): Promise<{ mode: OrientationMode }>;
  toggle(): Promise<{ mode: 'landscape' | 'portrait' }>;
}

const AppOrientation = registerPlugin<AppOrientationNative>('AppOrientation');

export const screenOrientation = {
  isSupported(): boolean {
    return Capacitor.isNativePlatform();
  },

  async setMode(mode: OrientationMode): Promise<OrientationMode> {
    if (!Capacitor.isNativePlatform()) return mode;
    try {
      const res = await AppOrientation.setMode({ mode });
      return res.mode;
    } catch {
      return mode;
    }
  },

  async toggle(): Promise<'landscape' | 'portrait'> {
    if (!Capacitor.isNativePlatform()) return 'landscape';
    try {
      const res = await AppOrientation.toggle();
      return res.mode;
    } catch {
      return 'landscape';
    }
  },
};

