import { TextField } from '@coachos/theme';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconButton } from '@/components/ui/icon-button';
import { Chip } from '@/components/ui/pill';
import { Spacing } from '@/constants/theme';
import { addLabel, removeLabel, type LabelLimits } from '@/lib/profile-labels';

const ADD_ICON = { ios: 'plus', android: 'add', web: 'add' } as const;

type LabelEditorProps = {
  title: string;
  helper?: string;
  placeholder: string;
  values: string[];
  limits: LabelLimits;
  /** Saves the whole list; resolves to an error to show, or null. */
  onChange: (next: string[]) => Promise<string | null>;
  disabled?: boolean;
};

/** Chips you add with Enter or + and remove with ×, saved as you go. */
export function LabelEditor({ title, helper, placeholder, values, limits, onChange, disabled }: LabelEditorProps) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async (next: string[]) => {
    setError(await onChange(next));
  };

  const add = () => {
    if (input.trim() === '') return;
    const result = addLabel(values, input, limits);
    if ('error' in result) {
      setError(result.error);
      return;
    }
    setInput('');
    if (result.list !== values) void save(result.list);
  };

  return (
    <View style={styles.root}>
      <ThemedText type="label" themeColor="textSecondary">
        {title}
      </ThemedText>
      {values.length > 0 ? (
        <View style={styles.chips}>
          {values.map((value) => (
            <Chip
              key={value}
              label={value}
              tone="neutral"
              onRemove={disabled ? undefined : () => void save(removeLabel(values, value))}
            />
          ))}
        </View>
      ) : null}
      <View style={styles.inputRow}>
        <TextField
          value={input}
          onChangeText={(text) => {
            setInput(text);
            setError(null);
          }}
          onSubmitEditing={add}
          submitBehavior="submit"
          returnKeyType="done"
          placeholder={placeholder}
          accessibilityLabel={`Add a ${limits.noun}`}
          maxLength={limits.max}
          editable={!disabled}
          style={styles.input}
        />
        <IconButton icon={ADD_ICON} label={`Add ${limits.noun}`} onPress={add} />
      </View>
      {error ? (
        <ThemedText type="meta" themeColor="danger">
          {error}
        </ThemedText>
      ) : helper ? (
        <ThemedText type="meta" themeColor="textMuted">
          {helper}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
  },
});
