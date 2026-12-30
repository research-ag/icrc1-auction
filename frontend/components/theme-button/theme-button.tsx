import { LightMode as LightModeIcon, DarkMode as DarkModeIcon } from '@mui/icons-material';
import { IconButton, useColorScheme } from '@mui/joy';
import { SxProps } from '@mui/joy/styles/types';

interface ThemeButtonProps {
  sx?: SxProps;
}

const ThemeButton = ({ sx }: ThemeButtonProps) => {
  const { mode, setMode } = useColorScheme();

  return (
    <IconButton sx={sx} variant="outlined" color="neutral" onClick={() => setMode(mode === 'dark' ? 'light' : 'dark')}>
      {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
    </IconButton>
  );
};

export default ThemeButton;
