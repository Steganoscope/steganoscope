// The way out of a screen: one step back, to the screen it was opened from. The swipe from the left edge does the same
// (the layout allows it for every screen that has this button; test/screens.test.ts). Going back to the start screen opens its menu again.
import { router, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { backedTo, isBack } from '../lib/route.ts';
import { wantMenu } from '../lib/menu.ts';
import { icons, useColors } from './ui.tsx';

export function Back({ onPress, color }: { onPress?: () => void; color?: string }) {
  const c = useColors(), navigation = useNavigation();
  useEffect(() => navigation.addListener('beforeRemove', e => {
    const routes = navigation.getState()?.routes ?? [], at = routes.findIndex(r => r.key === e.target);
    if (isBack(e.data.action.type) && backedTo(routes[at - 1]?.name)) wantMenu();
  }), [navigation]);
  return (
    <Pressable onPress={onPress ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={12}
      style={{ alignSelf: 'flex-start', width: 44, height: 44, justifyContent: 'center' }}>
      <SymbolView name={icons.back} size={24} tintColor={color ?? c.dim} />
    </Pressable>
  );
}
