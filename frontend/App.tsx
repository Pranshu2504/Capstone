import React from 'react';
import { Platform, StyleSheet, View, TouchableOpacity, Image, Text } from 'react-native';
import { NavigationContainer, createNavigationContainerRef, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Feather from 'react-native-vector-icons/Feather';

import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ApiBootGate } from '@/components/ApiBootGate';
import { ShareReceiver } from '@/components/ShareReceiver';
import { VoiceAgent } from '@/components/voice/VoiceAgent';
import { AddedReview } from '@/components/AddedReview';
import { ZoraTabBar } from '@/components/ZoraTabBar';
import { AppGrain } from '@/components/AppGrain';
import { useColors } from '@/hooks/useColors';
import type { GroupKey } from '@/lib/outfitGroups';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { MirrorProvider, useMirror } from '@/context/MirrorContext';
import { ThemeProvider, useTheme } from '@/context/ThemeContext';

import DoorScreen from '@/screens/DoorScreen';
import InterviewScreen from '@/screens/InterviewScreen';
import StylistScreen from '@/screens/StylistScreen';
import MirrorScreen from '@/screens/tabs/MirrorScreen';
import WardrobeScreen from '@/screens/tabs/WardrobeScreen';
import LensScreen from '@/screens/tabs/LensScreen';
import CalendarScreen from '@/screens/tabs/CalendarScreen';

import IdentityScreen from '@/screens/tabs/IdentityScreen';
import FriendsScreen from '@/screens/FriendsScreen';
import ForYouScreen from '@/screens/ForYouScreen';
import ClothingCategoryScreen from '@/screens/ClothingCategoryScreen';
import CategoryScreen from '@/screens/CategoryScreen';
import OutfitsScreen from '@/screens/OutfitsScreen';
import ScreenRemoteScreen from '@/screens/ScreenRemoteScreen';
import ProfileSetupScreen from '@/screens/ProfileSetupScreen';
import RecommendScreen from '@/screens/RecommendScreen';
import AskScreen from '@/screens/AskScreen';

export type RootStackParamList = {
  Door: undefined;
  Stylist: undefined;
  /** Ranked looks + shopping ideas; occasion preselects a chip. */
  Recommend: { occasion?: string } | undefined;
  /** The month planner (formerly the Calendar tab), opened from Home. */
  Plan: { date?: string } | undefined;
  Main: undefined;
  Identity: undefined;
  Friends: undefined;
  ForYou: undefined;
  /** live: wake the mirror's camera on arrival and lead with garment selection. */
  ScreenRemote: { live?: boolean } | undefined;
  /** Every piece in one category, and favourites. */
  Category: { category: string };
  /** Saved looks: all, or one sorting (optionally one value of it). */
  Outfits: { group?: GroupKey; value?: string } | undefined;
  /** One garment's detail and edit screen. */
  ClothingCategory: { itemId: string };
  /** onboarding: shown right after sign-up, before the main tabs. */
  Interview: { onboarding?: boolean } | undefined;
  /** Personal details for recommendations; onboarding right after sign-up. */
  ProfileSetup: { onboarding?: boolean } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Screens that must finish before anyone is taken to the mirror. */
const BEFORE_APP = ['', 'Door', 'ProfileSetup', 'Interview'];

/**
 * Scanning the mirror's QR opens the app with ?pair=…. Once the person is
 * signed in and set up, take them to the remote and connect.
 */
function MirrorDeepLink({ route }: { route: string }) {
  const { session, isSynced } = useAuth();
  const { pending, finishPending } = useMirror();
  React.useEffect(() => {
    if (!pending || !session || !isSynced || BEFORE_APP.includes(route)) return;
    go('ScreenRemote', { live: true });
    finishPending();
  }, [pending, session, isSynced, route, finishPending]);
  return null;
}
const Tab = createBottomTabNavigator();
const queryClient = new QueryClient();

function TabNavigator() {
  const colors = useColors();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Tab.Navigator
      tabBar={(props) => <ZoraTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen name="mirror" component={MirrorScreen} options={{ title: 'Home' }} />
      <Tab.Screen name="wardrobe" component={WardrobeScreen} options={{ title: 'Closet' }} />
      <Tab.Screen name="ask" component={AskScreen} options={{ title: 'Ask ZORA' }} />
      <Tab.Screen name="lens" component={LensScreen} options={{ title: 'Mirror' }} />
      <Tab.Screen name="profile" component={IdentityScreen} options={{ title: 'Me' }} />
    </Tab.Navigator>
    </View>
  );
}

const styles = StyleSheet.create({
});
/** Signing in or out changes whose closet this is: drop everything cached for the last one. */
function AccountWatch() {
  const { session, isLoaded, isSynced } = useAuth();
  const who = session && isSynced ? session.user.id : session ? undefined : null;
  const last = React.useRef<string | null | undefined>(undefined);
  React.useEffect(() => {
    if (!isLoaded || who === undefined) return;
    if (last.current !== undefined && last.current !== who) void queryClient.resetQueries();
    last.current = who;
  }, [who, isLoaded]);
  return null;
}

const go = (name: string, params?: object) => {
  if (navigationRef.isReady()) (navigationRef.navigate as (n: string, p?: object) => void)(name, params);
};

const back = () => {
  if (navigationRef.isReady() && navigationRef.canGoBack()) navigationRef.goBack();
};

function AppContent() {
  const { isLoaded } = useTheme();
  /** The screen on show, for the voice button. */
  const [route, setRoute] = React.useState('');
  const track = () => setRoute(navigationRef.getCurrentRoute()?.name ?? '');

  if (!isLoaded) return null; // Or a splash screen

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <ApiBootGate>
        <QueryClientProvider client={queryClient}>
          <MirrorProvider>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <KeyboardProvider>
              <NavigationContainer ref={navigationRef} onReady={track} onStateChange={track}>
                <AccountWatch />
                <MirrorDeepLink route={route} />
                <ShareReceiver
                  onAdded={() => {
                    if (navigationRef.isReady()) (navigationRef.navigate as (n: string, p: object) => void)('Main', { screen: 'wardrobe' });
                  }}
                />
                <VoiceAgent navigate={go} goBack={back} route={route}>
                  <Stack.Navigator screenOptions={{ headerShown: false }}>
                    <Stack.Screen name="Door" component={DoorScreen} />
                    <Stack.Screen name="Interview" component={InterviewScreen} />
                    <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
                    <Stack.Screen name="Stylist" component={StylistScreen} />
                    <Stack.Screen name="Recommend" component={RecommendScreen} />
                    <Stack.Screen name="Plan" component={CalendarScreen} />
                    <Stack.Screen name="Main" component={TabNavigator} />
                    <Stack.Screen name="Identity" component={IdentityScreen} options={{ presentation: 'modal' }} />
                    <Stack.Screen name="Friends" component={FriendsScreen} />
                    <Stack.Screen name="ForYou" component={ForYouScreen} />
                    <Stack.Screen name="Category" component={CategoryScreen} />
                    <Stack.Screen name="Outfits" component={OutfitsScreen} />
                    <Stack.Screen name="ClothingCategory" component={ClothingCategoryScreen} />
                    <Stack.Screen name="ScreenRemote" component={ScreenRemoteScreen} />
                  </Stack.Navigator>
                </VoiceAgent>
                <AddedReview />
                <AppGrain route={route} />
              </NavigationContainer>
            </KeyboardProvider>
          </GestureHandlerRootView>
          </MirrorProvider>
        </QueryClientProvider>
        </ApiBootGate>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  );
}
