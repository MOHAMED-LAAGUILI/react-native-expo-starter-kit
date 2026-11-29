import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '@/hooks/use-theme-color';
import { isAndroid } from '@/utils/platform';

/**
 * Android 15+ draws apps edge to edge: the system navigation bar (3-button
 * or gesture handle) floats over the app, so scrolling content shows through
 * it. Tab screens are covered by the tab bar's bottom padding; this paints the
 * same colour behind the system bar on every other screen (drawer routes,
 * auth, onboarding). It never takes touches.
 */
function NavigationBarBackdrop() {
  const { bottom } = useSafeAreaInsets();
  const { isDark } = useThemeColors();

  if (!isAndroid || bottom === 0)
    return null;

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: bottom,
        // Same colour as the tab bar, so the two read as one surface.
        backgroundColor: isDark ? '#000' : '#fff',
      }}
    />
  );
}

export { NavigationBarBackdrop };
