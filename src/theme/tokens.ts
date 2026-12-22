/**
 * FRYZ design tokens. One source of truth for colour, spacing and type.
 */

import type { TextStyle } from 'react-native';

export const palette = {
  bg: '#F7F6F2',
  bgSecondary: '#EEEDE8',
  card: '#FFFFFF',
  text: '#202321',
  textSecondary: '#747872',
  brand: '#E5A13A',
  brandDark: '#B97920',
  success: '#27845B',
  warning: '#D58A25',
  error: '#C74747',
  darkBg: '#171918',
  darkCard: '#222522',
  border: '#E3E1DA',
  borderStrong: '#D6D3CA',
} as const;

export const darkPalette = {
  bg: '#171918',
  bgSecondary: '#1D201E',
  card: '#222522',
  text: '#F3F2ED',
  textSecondary: '#9EA39C',
  brand: '#E5A13A',
  brandDark: '#F0BE72',
  success: '#3FA377',
  warning: '#D58A25',
  error: '#D66A6A',
  darkBg: '#171918',
  darkCard: '#222522',
  border: '#31352F',
  borderStrong: '#3E423B',
} as const;

export type ThemeColors = {
  [K in keyof typeof palette]: string;
};

export const lightTheme: ThemeColors = { ...palette };
export const darkTheme: ThemeColors = { ...darkPalette };

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  pill: 999,
} as const;

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

/** Type scale, kept small on purpose. */
export const type: Record<string, TextStyle> = {
  display: { fontSize: 34, lineHeight: 40, fontFamily: font.bold, letterSpacing: -0.6 },
  h1: { fontSize: 24, lineHeight: 30, fontFamily: font.bold, letterSpacing: -0.4 },
  h2: { fontSize: 19, lineHeight: 26, fontFamily: font.semibold, letterSpacing: -0.2 },
  h3: { fontSize: 16, lineHeight: 22, fontFamily: font.semibold },
  body: { fontSize: 15, lineHeight: 21, fontFamily: font.regular },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontFamily: font.semibold },
  small: { fontSize: 13, lineHeight: 18, fontFamily: font.regular },
  smallStrong: { fontSize: 13, lineHeight: 18, fontFamily: font.semibold },
  meta: { fontSize: 11, lineHeight: 15, fontFamily: font.medium, letterSpacing: 0.4 },
  numeric: {
    fontSize: 22,
    lineHeight: 28,
    fontFamily: font.bold,
    fontVariant: ['tabular-nums'],
  },
};

export const shadow = {
  card: {
    shadowColor: '#1A1C1A',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
} as const;
