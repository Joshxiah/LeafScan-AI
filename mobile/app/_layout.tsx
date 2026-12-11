/**
 * Root layout for the LeafScan AI mobile application.
 *
 * Wraps the whole app in LanguageProvider (so every screen, even
 * the sign-in screen, can read useLanguage) and AuthProvider (so
 * every screen can read who is logged in via useAuth).
 */

import '../global.css';

import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LanguageProvider } from '../src/context/LanguageContext';
import { AuthProvider } from '../src/context/AuthContext';
import { prepareTts } from '../src/utils/tts';

export default function RootLayout() {
  // Look up the phone's text-to-speech voices once at start-up, so the first
  // "Read Aloud" tap does not have to wait for the speech engine.
  useEffect(() => {
    void prepareTts();
  }, []);

  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AuthProvider>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: '#ffffff' },
            }}
          />
          <StatusBar style="light" />
        </AuthProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
