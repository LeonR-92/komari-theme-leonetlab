export const EDITORIAL_ACCENTS = ['terracotta', 'sage', 'slate', 'amber', 'plum', 'crimson'] as const
export type EditorialAccent = typeof EDITORIAL_ACCENTS[number]

export const EDITORIAL_THEME_COLORS: Record<EditorialAccent, Record<'light' | 'dark', string>> = {
  terracotta: { light: '#faf7f0', dark: '#161311' },
  sage: { light: '#f2f7f3', dark: '#101613' },
  slate: { light: '#f2f6fa', dark: '#10141a' },
  amber: { light: '#fcf7eb', dark: '#17140e' },
  plum: { light: '#faf3f7', dark: '#171116' },
  crimson: { light: '#fbf3f2', dark: '#181111' },
}

export const EDITORIAL_ACCENT_COLORS: Record<EditorialAccent, Record<'light' | 'dark', { primary: string, secondary: string }>> = {
  terracotta: {
    light: { primary: '#d46b47', secondary: '#b64f2d' },
    dark: { primary: '#e88c6c', secondary: '#cc6f50' },
  },
  sage: {
    light: { primary: '#3d7c5f', secondary: '#2b5f47' },
    dark: { primary: '#6cc297', secondary: '#4da378' },
  },
  slate: {
    light: { primary: '#3b6ea5', secondary: '#295484' },
    dark: { primary: '#74a9e3', secondary: '#558bc7' },
  },
  amber: {
    light: { primary: '#b87314', secondary: '#93580a' },
    dark: { primary: '#e6ad49', secondary: '#c98e2b' },
  },
  plum: {
    light: { primary: '#944b79', secondary: '#74355d' },
    dark: { primary: '#d484b7', secondary: '#b56598' },
  },
  crimson: {
    light: { primary: '#c4453c', secondary: '#9f2f27' },
    dark: { primary: '#eb756b', secondary: '#ce574e' },
  },
}
