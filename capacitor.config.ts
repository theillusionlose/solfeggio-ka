import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'ge.personal.solfeggio',
  appName: 'სოლფეჯიო',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#070B19',
    },
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#070B19',
      showSpinner: false,
    },
  },
};

export default config;
