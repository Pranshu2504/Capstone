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
import { ZoraTabBar } from '@/components/ZoraTabBar';
import { useColors } from '@/hooks/useColors';
import { AuthProvider } from '@/context/AuthContext';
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
import ScreenRemoteScreen from '@/screens/ScreenRemoteScreen';
import ProfileSetupScreen from '@/screens/ProfileSetupScreen';
import RecommendScreen from '@/screens/RecommendScreen';

export type RootStackParamList = {
  Door: undefined;
  Stylist: undefined;
  /** Ranked looks + shopping ideas; occasion preselects a chip. */
  Recommend: { occasion?: string } | undefined;
  Main: undefined;
  Identity: undefined;
  Friends: undefined;
  ForYou: undefined;
  /** live: wake the mirror's camera on arrival and lead with garment selection. */
  ScreenRemote: { live?: boolean } | undefined;
  /** One garment's detail and edit screen. */
  ClothingCategory: { itemId: string };
  /** onboarding: shown right after sign-up, before the main tabs. */
  Interview: { onboarding?: boolean } | undefined;
  /** Personal details for recommendations; onboarding right after sign-up. */
  ProfileSetup: { onboarding?: boolean } | undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

/** Scanning the mirror's QR opens the app with ?pair=…; land on the remote. */
function MirrorDeepLink() {
  const { deepLinkPaired } = useMirror();
  React.useEffect(() => {
    if (!deepLinkPaired) return;
    const go = () => {
      if (navigationRef.isReady()) navigationRef.navigate('ScreenRemote');
      else setTimeout(go, 100);
    };
    go();
  }, [deepLinkPaired]);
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
      <Tab.Screen
        name="mirror"
        component={MirrorScreen}
        options={{
          title: 'Today',
          tabBarIcon: ({ color }) => <Feather name="sun" size={24} color={color} />,
        }}
      />
      <Tab.Screen
        name="wardrobe"
        component={WardrobeScreen}
        options={{
          title: 'Wardrobe',
          tabBarIcon: ({ color }) => <Feather name="grid" size={24} color={color} />,
        }}
      />
      <Tab.Screen
        name="lens"
        component={LensScreen}
        options={{
          title: 'Lens',
          tabBarIcon: ({ color }) => <Feather name="camera" size={24} color={color} />,
        }}
      />
      <Tab.Screen
        name="calendar"
        component={CalendarScreen}
        options={{
          title: 'Calendar',
          tabBarIcon: ({ color }) => <Feather name="calendar" size={24} color={color} />,
        }}
      />
      <Tab.Screen
        name="profile"
        component={IdentityScreen}
        options={{
          title: 'Profile',
          tabBarIcon: ({ color }) => <Feather name="user" size={24} color={color} />,
        }}
      />
    </Tab.Navigator>
    </View>
  );
}

const styles = StyleSheet.create({
});
function AppContent() {
  const { isLoaded } = useTheme();

  if (!isLoaded) return null; // Or a splash screen

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <ApiBootGate>
        <QueryClientProvider client={queryClient}>
          <MirrorProvider>
          <GestureHandlerRootView style={{ flex: 1 }}>
            <KeyboardProvider>
              <NavigationContainer ref={navigationRef}>
                <MirrorDeepLink />
                <Stack.Navigator screenOptions={{ headerShown: false }}>
                  <Stack.Screen name="Door" component={DoorScreen} />
                  <Stack.Screen name="Interview" component={InterviewScreen} />
                  <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
                  <Stack.Screen name="Stylist" component={StylistScreen} />
                  <Stack.Screen name="Recommend" component={RecommendScreen} />
                  <Stack.Screen name="Main" component={TabNavigator} />
                  <Stack.Screen name="Identity" component={IdentityScreen} options={{ presentation: 'modal' }} />
                  <Stack.Screen name="Friends" component={FriendsScreen} />
                  <Stack.Screen name="ForYou" component={ForYouScreen} />
                  <Stack.Screen name="ClothingCategory" component={ClothingCategoryScreen} />
                  <Stack.Screen name="ScreenRemote" component={ScreenRemoteScreen} />
                </Stack.Navigator>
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
