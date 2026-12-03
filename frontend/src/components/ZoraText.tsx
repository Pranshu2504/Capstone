import React from "react";
import { Text, TextStyle, StyleSheet } from "react-native";
import { useColors } from "@/hooks/useColors";

interface ZoraTextProps {
  children: React.ReactNode;
  variant?: "display" | "heading" | "subheading" | "body" | "caption" | "brass" | "label";
  style?: TextStyle | TextStyle[];
  numberOfLines?: number;
}

export function ZoraText({ children, variant = "body", style, numberOfLines }: ZoraTextProps) {
  const colors = useColors();

  const variantStyles: Record<string, TextStyle> = {
    display: {
      fontFamily: "SchibstedGrotesk_800ExtraBold",
      fontSize: 32,
      lineHeight: 40,
      color: colors.warmWhite,
      letterSpacing: -0.5,
    },
    heading: {
      fontFamily: "SchibstedGrotesk_800ExtraBold",
      fontSize: 24,
      lineHeight: 32,
      color: colors.warmWhite,
      letterSpacing: -0.3,
    },
    subheading: {
      fontFamily: "SchibstedGrotesk_500Medium",
      fontSize: 13,
      lineHeight: 18,
      color: colors.warmWhite,
      letterSpacing: 1.5,
      textTransform: "uppercase",
    },
    body: {
      fontFamily: "SchibstedGrotesk_400Regular",
      fontSize: 15,
      lineHeight: 22,
      color: colors.warmWhite,
    },
    caption: {
      fontFamily: "SchibstedGrotesk_400Regular",
      fontSize: 11,
      lineHeight: 16,
      color: colors.mutedForeground,
      letterSpacing: 0.3,
    },
    brass: {
      fontFamily: "SchibstedGrotesk_500Medium",
      fontSize: 11,
      lineHeight: 16,
      color: colors.brassText,
      letterSpacing: 2,
      textTransform: "uppercase",
    },
    label: {
      fontFamily: "SchibstedGrotesk_500Medium",
      fontSize: 12,
      lineHeight: 17,
      color: colors.mutedForeground,
      letterSpacing: 0.5,
    },
  };

  return (
    <Text style={[variantStyles[variant], style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}
