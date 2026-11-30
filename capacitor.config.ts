import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.jaineel.chronicle',
  appName: 'Chronicle',
  webDir: 'dist',
  backgroundColor: '#222326',
  ios: {
    contentInset: 'never',
    backgroundColor: '#222326',
  },
  plugins: {
    SplashScreen: { launchShowDuration: 600, backgroundColor: '#222326', showSpinner: false },
    StatusBar: { style: 'DARK', backgroundColor: '#222326', overlaysWebView: false },
    LocalNotifications: { iconColor: '#b8323b' },
  },
};

export default config;
