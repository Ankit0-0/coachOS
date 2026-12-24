import { useId } from 'react';
import Svg, { ClipPath, Defs, Path, Rect } from 'react-native-svg';

import { useTheme } from '../provider';

export type StarFill = 'full' | 'half' | 'empty';

// Material "star", 24×24.
const STAR_PATH = 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z';
const OUTLINE = 1.5;

/**
 * One rating star. Drawn, not an icon font: Material Symbols on Android and
 * web has no filled star, so full and empty would look alike.
 */
export function StarGlyph({ fill, size = 16 }: { fill: StarFill; size?: number }) {
  const theme = useTheme();
  const clipId = `star-half-${useId().replace(/:/g, '')}`;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {fill === 'full' ? (
        <Path d={STAR_PATH} fill={theme.rating} stroke={theme.rating} strokeWidth={OUTLINE} strokeLinejoin="round" />
      ) : (
        <Path d={STAR_PATH} fill="none" stroke={fill === 'half' ? theme.rating : theme.borderStrong} strokeWidth={OUTLINE} strokeLinejoin="round" />
      )}
      {fill === 'half' ? (
        <>
          <Defs>
            <ClipPath id={clipId}>
              <Rect x={0} y={0} width={12} height={24} />
            </ClipPath>
          </Defs>
          <Path d={STAR_PATH} fill={theme.rating} clipPath={`url(#${clipId})`} />
        </>
      ) : null}
    </Svg>
  );
}
