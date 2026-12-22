import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Small motion helpers. They use the built-in React Native animation API so
 * the app needs no extra native module.
 */

/** Fades and lifts its children in on mount. */
export function FadeIn({
  children,
  delay = 0,
  duration = 340,
  offset = 12,
  style,
}: {
  children: ReactNode;
  delay?: number;
  duration?: number;
  offset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const run = Animated.timing(anim, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [anim, delay, duration]);

  return (
    <Animated.View
      style={[
        {
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] }) }],
        },
        style,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Endless gentle pulse, for skeletons and loading marks. */
export function Pulse({
  children,
  min = 0.45,
  max = 1,
  duration = 780,
  style,
}: {
  children: ReactNode;
  min?: number;
  max?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const anim = useRef(new Animated.Value(min)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, { toValue: max, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(anim, { toValue: min, duration, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [anim, min, max, duration]);

  return <Animated.View style={[{ opacity: anim }, style]}>{children}</Animated.View>;
}

/** Grows or shrinks its children once when `active` becomes true. */
export function Pop({
  children,
  active,
  style,
}: {
  children: ReactNode;
  active: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const anim = useRef(new Animated.Value(active ? 1 : 0.9)).current;

  useEffect(() => {
    Animated.spring(anim, {
      toValue: active ? 1 : 0.94,
      useNativeDriver: true,
      friction: 6,
      tension: 140,
    }).start();
  }, [active, anim]);

  return <Animated.View style={[{ transform: [{ scale: anim }] }, style]}>{children}</Animated.View>;
}
