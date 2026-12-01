import React, { useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Feather from 'react-native-vector-icons/Feather';

/** Dark or light ink for text on a garment colour. */
function inkOn(hex: string | undefined): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return 'rgba(255,255,255,0.85)';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? 'rgba(20,20,20,0.55)' : 'rgba(255,255,255,0.85)';
}

/**
 * A garment's photo. Without one (or if it fails to load) it shows a clear
 * placeholder in the garment's own colour: a hanger and, if there's room, the
 * colour name, so it never pretends to be a picture of something else.
 */
export default function GarmentPhoto({
  uri,
  color,
  label,
  style,
  fit = 'contain',
  iconSize = 22,
}: {
  uri?: string | null;
  color?: string;
  label?: string;
  style?: StyleProp<ViewStyle>;
  fit?: 'contain' | 'cover';
  iconSize?: number;
}) {
  const [failed, setFailed] = useState(false);
  const showPhoto = Boolean(uri) && !failed;
  const ink = inkOn(color);
  return (
    <View style={[styles.box, { backgroundColor: showPhoto ? '#FFFFFF' : color ?? '#8B8682' }, style]}>
      {showPhoto ? (
        <Image
          source={{ uri: uri! }}
          style={StyleSheet.absoluteFill}
          resizeMode={fit}
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={styles.placeholder} accessibilityLabel={label ? `${label}, no photo` : 'no photo'}>
          <Feather name="image" size={iconSize} color={ink} />
          {!!label && iconSize >= 18 && (
            <Text style={[styles.label, { color: ink }]} numberOfLines={1}>
              {label}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  placeholder: { alignItems: 'center', justifyContent: 'center', gap: 6, padding: 6 },
  label: { fontFamily: 'Inter_500Medium', fontSize: 10, letterSpacing: 0.4, textTransform: 'lowercase' },
});
