import { useAppearance } from '../provider';
import { Toggle } from './controls';
import { Card, ListRow, Section } from './surfaces';

/**
 * Profile's dark mode switch; applies at once and is remembered. A stored
 * legacy 'system' still resolves, and the switch shows what it resolved to.
 */
export function AppearanceSection() {
  const { scheme, setMode } = useAppearance();
  const isDark = scheme === 'dark';
  return (
    <Section title="Appearance">
      <Card padded={false}>
        <ListRow
          label="Dark mode"
          trailing={
            <Toggle
              value={isDark}
              onValueChange={(dark) => setMode(dark ? 'dark' : 'light')}
              accessibilityLabel="Dark mode"
            />
          }
        />
      </Card>
    </Section>
  );
}
