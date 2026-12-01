import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.psilab.docvault',
  appName: 'Doc Vault PsiLab',
  webDir: 'dist',
  ios: {
    scrollEnabled: false,
    allowsLinkPreview: false,
  },
  plugins: {
    // Android 15+ (targetSdk 36) luôn vẽ tràn viền: tiêm --safe-area-inset-* vào WebView để header/tab bar
    // không bị status bar và thanh điều hướng đè lên (xem src/index.css).
    SystemBars: {
      insetsHandling: 'css',
    },
  },
};

export default config;
