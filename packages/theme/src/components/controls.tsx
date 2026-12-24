import { SymbolView } from 'expo-symbols';
import { useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '../provider';
import type { ThemeColor } from '../themes';
import { CountBadge } from './chips';
import { HitTarget, Radii, Spacing, Type } from '../tokens';
import { ThemedText } from './text';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

type ButtonProps = Omit<PressableProps, 'style' | 'children'> & {
  label: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  loading?: boolean;
  fullWidth?: boolean;
  icon?: SymbolName;
  /** Where the icon sits: before the label (default), or after it, as for "Explore coaches →". */
  iconPosition?: 'start' | 'end';
};

const BUTTON_TEXT: Record<ButtonVariant, ThemeColor> = {
  primary: 'onPrimary',
  secondary: 'textPrimary',
  danger: 'danger',
  ghost: 'primary',
};

export function Button({
  label,
  variant = 'primary',
  size = 'md',
  loading = false,
  fullWidth = false,
  disabled,
  icon,
  iconPosition = 'start',
  ...rest
}: ButtonProps) {
  const theme = useTheme();
  const isDisabled = disabled || loading;
  const textColor = BUTTON_TEXT[variant];

  const fill = (pressed: boolean) => {
    switch (variant) {
      case 'primary':
        return { backgroundColor: pressed ? theme.primaryPressed : theme.primary };
      case 'secondary':
        return { backgroundColor: pressed ? theme.surfaceInset : theme.surface, borderWidth: 1, borderColor: theme.border };
      case 'danger':
        return { backgroundColor: theme.dangerSoft };
      case 'ghost':
        return pressed ? { backgroundColor: theme.chipBg } : undefined;
    }
  };

  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={!!isDisabled}
      aria-busy={loading}
      disabled={isDisabled}
      hitSlop={size === 'sm' ? (HitTarget - 36) / 2 : undefined}
      style={({ pressed }) => [
        styles.button,
        size === 'sm' ? styles.sm : styles.md,
        fullWidth && styles.fullWidth,
        fill(pressed && !isDisabled),
        isDisabled && styles.disabled,
      ]}
      {...rest}>
      {loading ? (
        <ActivityIndicator size="small" color={theme[textColor]} />
      ) : (
        <>
          {icon && iconPosition === 'start' ? <SymbolView name={icon} size={16} tintColor={theme[textColor]} /> : null}
          <ThemedText themeColor={textColor} style={size === 'sm' ? Type.smallBold : Type.button}>
            {label}
          </ThemedText>
          {icon && iconPosition === 'end' ? <SymbolView name={icon} size={16} tintColor={theme[textColor]} /> : null}
        </>
      )}
    </Pressable>
  );
}

type IconButtonProps = {
  icon: SymbolName;
  /** Read out in place of the icon, so say what it does: "Call Marcus Bell". */
  label: string;
  onPress: () => void;
  /** A count in the top corner, such as unread notifications; nothing at 0. Say it in `label` too. */
  badge?: number;
};

/** The bell's badge stops at this, so it stays a small dot: "9+". */
const ICON_BADGE_MAX = 9;

/** A round, outlined icon-only button. */
export function IconButton({ icon, label, onPress, badge = 0 }: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.iconButton,
        { borderColor: theme.border, backgroundColor: pressed ? theme.surfaceInset : theme.surface },
      ]}>
      <SymbolView name={icon} size={18} tintColor={theme.primary} />
      {badge > 0 ? (
        <View style={styles.iconBadge} pointerEvents="none" importantForAccessibility="no-hide-descendants">
          <CountBadge count={badge} max={ICON_BADGE_MAX} />
        </View>
      ) : null}
    </Pressable>
  );
}

export const CALL_ICON: SymbolName = { ios: 'phone', android: 'call', web: 'call' };
export const MESSAGE_ICON: SymbolName = { ios: 'message', android: 'chat', web: 'chat' };
export const CLOSE_ICON: SymbolName = { ios: 'xmark', android: 'close', web: 'close' };
export const EDIT_ICON: SymbolName = { ios: 'pencil', android: 'edit', web: 'edit' };
export const GALLERY_ICON: SymbolName = { ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' };

const CHECK: SymbolName = { ios: 'checkmark', android: 'check', web: 'check' };

type CheckboxProps = {
  checked: boolean;
  onPress?: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
};

/**
 * 24pt circle (landing CheckInVisual): primary fill and check when done,
 * outlined when not. Padded out to a 44pt target.
 */
export function Checkbox({ checked, onPress, accessibilityLabel, disabled }: CheckboxProps) {
  const theme = useTheme();
  const box = (
    <View
      style={[
        styles.check,
        checked
          ? { backgroundColor: theme.primary, borderColor: theme.primary }
          : { borderColor: theme.borderStrong },
      ]}>
      {checked ? <SymbolView name={CHECK} size={14} weight="bold" tintColor={theme.onPrimary} /> : null}
    </View>
  );
  if (!onPress) return box;
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={checked}
      aria-disabled={!!disabled}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      hitSlop={(HitTarget - 24) / 2}
      style={({ pressed }) => [pressed && styles.pressed, disabled && styles.disabled]}>
      {box}
    </Pressable>
  );
}

type SegmentedOption<T extends string> = { value: T; label: string; accessibilityLabel?: string };

type SegmentedControlProps<T extends string> = {
  options: readonly SegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  accessibilityLabel?: string;
  disabled?: boolean;
};

/** Selected segment takes the primary fill. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  disabled,
}: SegmentedControlProps<T>) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      style={[styles.segments, { backgroundColor: theme.surfaceInset, borderColor: theme.border }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.accessibilityLabel}
            aria-checked={selected}
            aria-disabled={!!disabled}
            disabled={disabled}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => [
              styles.segment,
              selected && { backgroundColor: theme.primary },
              pressed && !selected && { backgroundColor: theme.chipBg },
            ]}>
            <ThemedText type="smallBold" themeColor={selected ? 'onPrimary' : 'textSecondary'} numberOfLines={1}>
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

type ChoiceChipProps = {
  label: string;
  /** Second line, e.g. "30 Dec" under "Tue". */
  detail?: string;
  selected: boolean;
  onPress: () => void;
  /** 'radio' when one of a group is picked, 'checkbox' when any number are. */
  role?: 'radio' | 'checkbox';
  accessibilityLabel?: string;
  disabled?: boolean;
};

/** A pressable chip for filters and quick picks; selected takes the primary fill. */
export function ChoiceChip({
  label,
  detail,
  selected,
  onPress,
  role = 'radio',
  accessibilityLabel,
  disabled,
}: ChoiceChipProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel}
      aria-checked={selected}
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.choiceChip,
        {
          backgroundColor: selected ? theme.primary : theme.chipNeutralBg,
          borderColor: selected ? theme.primary : theme.border,
        },
        pressed && !selected && { backgroundColor: theme.chipBg },
        disabled && styles.disabled,
      ]}>
      <ThemedText type="smallBold" themeColor={selected ? 'onPrimary' : 'chipNeutralText'} numberOfLines={1}>
        {label}
      </ThemedText>
      {detail ? (
        <ThemedText type="chip" themeColor={selected ? 'onPrimary' : 'chipNeutralText'} numberOfLines={1}>
          {detail}
        </ThemedText>
      ) : null}
    </Pressable>
  );
}

type ToggleProps = {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
  disabled?: boolean;
};

/** On/off switch on the primary track. */
export function Toggle({ value, onValueChange, accessibilityLabel, disabled }: ToggleProps) {
  const theme = useTheme();
  return (
    <Switch
      accessibilityLabel={accessibilityLabel}
      value={value}
      onValueChange={onValueChange}
      disabled={disabled}
      trackColor={{ false: theme.border, true: theme.primary }}
      // Not `surface`: in dark mode that is the card colour, so the thumb vanished.
      thumbColor={value ? theme.onPrimary : theme.textMuted}
      // Web ignores thumbColor while on; activeThumbColor is its override.
      {...({ activeThumbColor: theme.onPrimary } as object)}
    />
  );
}

const CHEVRON_DOWN: SymbolName = { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' };

type SelectOption<T extends string> = { value: T; label: string };

type SelectProps<T extends string> = {
  options: readonly SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Leading caption inside the field, e.g. "Subscription". */
  label?: string;
  accessibilityLabel: string;
  disabled?: boolean;
};

/** Past this many options the open list scrolls instead of growing. */
const SELECT_VISIBLE_OPTIONS = 6;

/** Dropdown: a field showing the choice; the options open inline below it. */
export function Select<T extends string>({
  options,
  value,
  onChange,
  label,
  accessibilityLabel,
  disabled,
}: SelectProps<T>) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const list = useRef<ScrollView>(null);
  const selected = options.find((option) => option.value === value);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const isOpen = open && !disabled;
  const scrolls = options.length > SELECT_VISIBLE_OPTIONS;

  return (
    <View style={styles.select}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}: ${selected?.label ?? 'not set'}`}
        aria-expanded={isOpen}
        aria-disabled={!!disabled}
        disabled={disabled}
        onPress={() => setOpen((current) => !current)}
        style={({ pressed }) => [
          styles.field,
          styles.selectField,
          {
            backgroundColor: pressed ? theme.surfaceInset : theme.surface,
            borderColor: isOpen ? theme.primary : theme.borderInput,
          },
          disabled && styles.disabled,
        ]}>
        {label ? (
          <ThemedText type="small" themeColor="textSecondary" style={styles.selectLabel}>
            {label}
          </ThemedText>
        ) : null}
        <ThemedText type="smallBold" numberOfLines={1} style={!label && styles.selectLabel}>
          {selected?.label ?? ''}
        </ThemedText>
        <SymbolView
          name={CHEVRON_DOWN}
          size={18}
          tintColor={theme.textSecondary}
          style={isOpen && styles.flipped}
        />
      </Pressable>

      {isOpen ? (
        <ScrollView
          ref={list}
          accessibilityRole="radiogroup"
          accessibilityLabel={accessibilityLabel}
          scrollEnabled={scrolls}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          // Opens on the current choice, a little down so the one before shows too.
          onLayout={() => list.current?.scrollTo({ y: Math.max(0, selectedIndex - 1) * HitTarget, animated: false })}
          style={[
            styles.menu,
            scrolls && styles.menuScrolls,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}>
          {options.map((option) => {
            const isSelected = option.value === value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                aria-checked={isSelected}
                onPress={() => {
                  setOpen(false);
                  if (!isSelected) onChange(option.value);
                }}
                style={({ pressed }) => [styles.option, pressed && { backgroundColor: theme.surfaceInset }]}>
                <ThemedText type={isSelected ? 'smallBold' : 'small'} style={styles.selectLabel}>
                  {option.label}
                </ThemedText>
                {isSelected ? <SymbolView name={CHECK} size={16} tintColor={theme.primary} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

type TextFieldProps = Omit<TextInputProps, 'style'> & {
  /** The bordered frame. */
  style?: StyleProp<ViewStyle>;
  /** Text-level tweaks on the input itself: alignment, letter spacing. */
  inputStyle?: StyleProp<TextStyle>;
  invalid?: boolean;
  /** Trailing element inside the field, e.g. a unit or a toggle. */
  trailing?: ReactNode;
  /** The input itself, e.g. to focus it. */
  ref?: Ref<TextInput>;
};

/** Bordered single-line input; the border darkens on focus. */
export function TextField({
  style,
  inputStyle,
  invalid,
  trailing,
  onFocus,
  onBlur,
  multiline,
  editable,
  ...rest
}: TextFieldProps) {
  const theme = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = invalid ? theme.danger : focused ? theme.primary : theme.borderInput;
  // Read-only fields sit on the inset tint, so they don't look typeable.
  const readOnly = editable === false;
  return (
    <View
      style={[
        styles.field,
        multiline && styles.fieldMultiline,
        { backgroundColor: readOnly ? theme.surfaceInset : theme.surface, borderColor },
        style,
      ]}>
      <TextInput
        placeholderTextColor={theme.textMuted}
        selectionColor={theme.primary}
        cursorColor={theme.primary}
        multiline={multiline}
        editable={editable}
        {...rest}
        onFocus={(event) => {
          setFocused(true);
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
        style={[styles.input, multiline && styles.inputMultiline, { color: theme.textPrimary }, inputStyle]}
      />
      {trailing}
    </View>
  );
}

const SHOW_ICON: SymbolName = { ios: 'eye', android: 'visibility', web: 'visibility' };
const HIDE_ICON: SymbolName = { ios: 'eye.slash', android: 'visibility_off', web: 'visibility_off' };

/** Password field with a show/hide toggle; each field keeps its own state. */
export function PasswordInput({ editable = true, ...rest }: Omit<TextFieldProps, 'secureTextEntry' | 'trailing'>) {
  const theme = useTheme();
  const [isVisible, setIsVisible] = useState(false);
  return (
    <TextField
      autoCapitalize="none"
      autoCorrect={false}
      {...rest}
      editable={editable}
      secureTextEntry={!isVisible}
      trailing={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isVisible ? 'Hide password' : 'Show password'}
          onPress={() => setIsVisible((current) => !current)}
          disabled={!editable}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
          <SymbolView name={isVisible ? HIDE_ICON : SHOW_ICON} size={20} tintColor={theme.textSecondary} />
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    gap: Spacing.two,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  md: {
    minHeight: 48,
    paddingHorizontal: Spacing.threeHalf,
  },
  sm: {
    minHeight: 36,
    paddingHorizontal: Spacing.twoHalf,
    borderRadius: Radii.sm,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.7,
  },
  iconButton: {
    width: HitTarget,
    height: HitTarget,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBadge: {
    position: 'absolute',
    top: -Spacing.one,
    right: -Spacing.one,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: Radii.pill,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Wraps to a second row rather than overflowing a narrow screen.
  segments: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: Spacing.one,
    gap: Spacing.one,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  // Sized to the label, then sharing what's left, so a longer label isn't truncated.
  segment: {
    flexGrow: 1,
    flexBasis: 'auto',
    minHeight: HitTarget,
    paddingHorizontal: Spacing.two,
    borderRadius: Radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceChip: {
    minHeight: HitTarget,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    borderRadius: Radii.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: Radii.md,
    borderWidth: 1,
  },
  fieldMultiline: {
    alignItems: 'flex-start',
  },
  select: {
    gap: Spacing.one,
  },
  selectField: {
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  selectLabel: {
    flex: 1,
  },
  flipped: {
    transform: [{ rotate: '180deg' }],
  },
  menu: {
    borderRadius: Radii.md,
    borderWidth: 1,
    padding: Spacing.one,
  },
  // Half a row past the limit, so it's plain the list goes on.
  menuScrolls: {
    maxHeight: HitTarget * (SELECT_VISIBLE_OPTIONS + 0.5) + Spacing.two,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: HitTarget,
    paddingHorizontal: Spacing.twoHalf,
    borderRadius: Radii.sm,
  },
  input: {
    flex: 1,
    // Lets a narrow field shrink the input instead of it overflowing (web).
    minWidth: 0,
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.twoHalf,
    ...Type.body,
  },
  inputMultiline: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  toggle: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
    minWidth: HitTarget,
  },
});
