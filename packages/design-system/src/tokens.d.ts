export interface ColorScheme {
  background: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  primary: string;
  primaryText: string;
  success: string;
  warning: string;
  danger: string;
}

export interface Tokens {
  colors: { light: ColorScheme; dark: ColorScheme };
  memberColors: string[];
  familyColor: string;
  radius: { sm: number; md: number; lg: number; xl: number };
  spacing: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', number>;
  breakpoints: { tablet: number; desktop: number };
}

declare const tokens: Tokens;
export = tokens;
