import { createTheme, type MantineColorsTuple } from '@mantine/core';

/** Verde "grama" (cor principal) — do mais claro ao mais escuro. */
const grass: MantineColorsTuple = ['#effbe9', '#ddf3d2', '#bce6a6', '#97d877', '#79cc4f', '#6fbf4a', '#5fb03c', '#4f9a2e', '#3f7c24', '#2f5f19'];

/** Tons escuros: [0] texto · [2] texto apagado · [4] bordas · [5] hover · [6] cartões · [7] fundo da página. */
const dark: MantineColorsTuple = ['#e8eaed', '#c4c8cf', '#959ba5', '#6b717c', '#2b3038', '#20242b', '#181b20', '#111317', '#0c0e11', '#08090b'];

export const theme = createTheme({
  primaryColor: 'grass',
  primaryShade: { light: 6, dark: 6 },
  colors: { grass, dark },
  fontFamily: "Inter, 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif",
  defaultRadius: 'md',
  cursorType: 'pointer',
  headings: {
    fontWeight: '700',
    sizes: {
      h1: { fontSize: '26px', lineHeight: '1.2' },
      h2: { fontSize: '17px', lineHeight: '1.3' },
      h3: { fontSize: '14px', lineHeight: '1.3' },
    },
  },
  components: {
    Card: { defaultProps: { withBorder: true, padding: 'lg', radius: 'lg' } },
    Paper: { defaultProps: { radius: 'lg' } },
    Badge: { defaultProps: { radius: 'sm', variant: 'light' }, styles: { root: { textTransform: 'none', fontWeight: 500 } } },
    Tooltip: { defaultProps: { openDelay: 300, withArrow: true } },
    Drawer: { defaultProps: { position: 'right', size: 560 } },
    Modal: { defaultProps: { centered: true, radius: 'lg' } },
    Menu: { defaultProps: { radius: 'md', shadow: 'lg' } },
    Select: { defaultProps: { checkIconPosition: 'right' } },
  },
});

/** Cores dos níveis de aviso. */
export const LEVEL_COLOR = { error: 'red', warn: 'yellow', info: 'blue', ok: 'grass' } as const;
