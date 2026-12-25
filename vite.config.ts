import { defineConfig } from 'vite'
export default defineConfig({
  server: {
    fs: {
      // The dev server hands out any file in this folder, and with --host it
      // does so to everyone on the Wi-Fi. The league's record holds the secret
      // behind every vault to come. Our list replaces Vite's own, repeated here.
      deny: [
        ...['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'],
        '**/data.nosync/**',
      ],
    },
  },
})
