import { createContext, useContext } from 'react';
import { darkTheme, lightTheme, type ThemeColors } from './tokens';

export const ThemeContext = createContext<{
  colors: ThemeColors;
  dark: boolean;
  setDark: (value: boolean) => void;
}>({ colors: lightTheme, dark: false, setDark: () => {} });

export function useTheme() {
  return useContext(ThemeContext);
}

export { lightTheme, darkTheme };
