import { StyleSheet, Text, View } from 'react-native';

import { CheckIcon, ClockIcon } from '../../components/icons';
import { color, font } from '../../theme/tokens';

type StepState = 'done' | 'current' | 'upcoming';

type Props = {
  state: StepState;
  title: string;
  subtitle?: string;
  /** Colour of the connector below this step; omit on the last step. */
  connector?: 'done' | 'pending';
  last?: boolean;
};

export function TimelineStep({ state, title, subtitle, connector, last }: Props) {
  return (
    <View style={styles.row}>
      <View style={styles.rail}>
        {state === 'done' && (
          <View style={[styles.node, styles.nodeDone]}>
            <CheckIcon size={18} color="#FFFFFF" strokeWidth={3} />
          </View>
        )}
        {state === 'current' && (
          <View style={[styles.node, styles.nodeCurrent]}>
            <ClockIcon size={17} color={color.semantic.warning.textStrong} strokeWidth={2.6} />
          </View>
        )}
        {state === 'upcoming' && <View style={[styles.node, styles.nodeUpcoming]} />}
        {connector && (
          <View
            style={[
              styles.connector,
              { backgroundColor: connector === 'done' ? color.semantic.success.textStrong : '#E0DBD5' },
            ]}
          />
        )}
      </View>
      <View style={[styles.copy, last && styles.copyLast]}>
        <Text style={[styles.title, state === 'upcoming' && styles.titleUpcoming]}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 14,
  },
  rail: {
    alignItems: 'center',
    gap: 4,
  },
  node: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeDone: {
    backgroundColor: color.semantic.success.textStrong,
  },
  nodeCurrent: {
    backgroundColor: color.semantic.warning.background,
    borderWidth: 2,
    borderColor: color.semantic.warning.border,
  },
  nodeUpcoming: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: color.surface.fillMuted,
  },
  connector: {
    flexGrow: 1,
    width: 2,
    minHeight: 22,
  },
  copy: {
    flex: 1,
    gap: 2,
    paddingTop: 4,
    paddingBottom: 14,
  },
  copyLast: {
    paddingBottom: 0,
  },
  title: {
    color: color.ink.primary,
    fontSize: 16,
    fontFamily: font.family.bold,
  },
  titleUpcoming: {
    color: '#8A847D',
  },
  subtitle: {
    color: color.ink.secondary,
    fontSize: 14,
    fontFamily: font.family.regular,
  },
});
