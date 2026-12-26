/**
 * The dispute's messages (ADR-0023 §6), on the redeemer's RedeemDisputed and the receiver's
 * DealerReported / DistReported. One shared thread with the other person and Pantan:
 *
 * - his own messages on the right (red), the other person's on the left (grey, with the name),
 *   Pantan's on the left marked "Pantan", the decision as a highlighted card;
 * - while DISPUTED, a multi-line box (500 characters) and Send; after the decision, read only;
 * - refreshed every 20 s while the screen is focused and the dispute is open, on focus, and on push.
 */
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, TextInput, View } from 'react-native';

import { ApiError, now, type DisputeMessage } from '@/api';
import { Button, InfoBox, SectionHeader, Skeleton, Txt } from '@/components/ui';
import { disputeDrafts, useDisputeThread, usePostDisputeMessage } from '@/hooks/api';
import { toast } from '@/store/ui';
import { colors, fontFamily, radii } from '@/theme';
import { relativeDateTime } from '@/utils/format';

/** post_dispute_message takes 1–500 characters (supabase/CONTRACT-0023.md). */
export const DISPUTE_MESSAGE_MAX = 500;

export function DisputeMessages({ id, counterparty }: { id: string; counterparty: string }) {
  const { t } = useTranslation('redeem');
  const tc = useTranslation('common').t;
  const focused = useIsFocused();
  const q = useDisputeThread(id, { poll: focused });
  const [text, setText] = useState(() => disputeDrafts.get(id) ?? '');
  const post = usePostDisputeMessage({
    onSuccess: () => {
      setText('');
      disputeDrafts.delete(id);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'NETWORK') toast(tc('errors.network'));
      else if (e instanceof ApiError && e.code !== 'UNAUTHENTICATED') toast(e.message);
      else toast(t('messages.sendFailed'));
      void q.refetch();
    },
  });

  // Back on this screen (from Report Issue, the notifications…): fetch what came meanwhile.
  const refetch = q.refetch;
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      void refetch();
    }, [refetch]),
  );

  const thread = q.data;
  const body = text.trim();
  const send = () => {
    if (!body || post.isPending) return;
    post.mutate({ id, body });
  };

  return (
    <View style={styles.section}>
      <SectionHeader title={t('messages.title')} />
      {thread ? (
        <>
          {thread.messages.length ? (
            <View style={styles.thread}>
              {thread.messages.map((m) => (
                <Bubble key={m.id} m={m} />
              ))}
            </View>
          ) : !thread.canPost ? (
            <Txt s={14} c={colors.ink2}>
              {t('messages.empty')}
            </Txt>
          ) : null}
          {thread.canPost ? (
            <View style={styles.composer}>
              {thread.messages.length === 0 ? (
                <Txt s={14} lh={1.45} c={colors.ink2}>
                  {t('messages.intro', { name: counterparty })}
                </Txt>
              ) : null}
              <MessageInput value={text} onChangeText={setText} placeholder={t('messages.placeholder')} />
              <View style={styles.sendRow}>
                <Txt s={13} c={colors.ink2}>
                  {t('messages.count', { count: text.length, max: DISPUTE_MESSAGE_MAX })}
                </Txt>
                <Button
                  label={post.isPending ? t('messages.sending') : t('messages.send')}
                  icon="chat"
                  onPress={send}
                  loading={post.isPending}
                  disabled={!body}
                  style={styles.send}
                />
              </View>
            </View>
          ) : thread.state === 'RESOLVED_RECEIVER' || thread.state === 'RESOLVED_REDEEMER' ? (
            <InfoBox icon="info">{t('messages.closed')}</InfoBox>
          ) : null}
        </>
      ) : q.isError ? (
        <View style={styles.errorRow}>
          <Txt s={14} c={colors.ink2}>
            {t('messages.loadFailed')}
          </Txt>
          <Button label={t('messages.retry')} variant="link" onPress={() => void q.refetch()} />
        </View>
      ) : (
        <Skeleton height={96} radius={18} />
      )}
    </View>
  );
}

/** The multi-line message box (500 characters), also used by "I didn't get the cash". */
export function MessageInput({
  value,
  onChangeText,
  placeholder,
  label,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  label?: string;
}) {
  return (
    <TextInput
      allowFontScaling={false}
      multiline
      textAlignVertical="top"
      value={value}
      onChangeText={onChangeText}
      maxLength={DISPUTE_MESSAGE_MAX}
      placeholder={placeholder}
      placeholderTextColor={colors.placeholder}
      accessibilityLabel={label ?? placeholder}
      style={styles.input}
    />
  );
}

function Bubble({ m }: { m: DisputeMessage }) {
  const { t } = useTranslation('redeem');
  const time = relativeDateTime(m.createdAt, now());
  const pantan = m.author === 'ADMIN';
  if (m.decision) {
    return (
      <View style={styles.decision} accessible accessibilityLabel={t('messages.a11yOther', { name: t('messages.decision'), time, body: m.body })}>
        <Txt s={13} w={800} c={colors.red}>
          {t('messages.decision')}
        </Txt>
        <Txt s={15} lh={1.45}>
          {m.body}
        </Txt>
        <Txt s={12} c={colors.ink2}>
          {time}
        </Txt>
      </View>
    );
  }
  const name = pantan ? t('messages.pantan') : m.name;
  return (
    <View
      style={[styles.bubble, m.mine ? styles.mine : styles.theirs, pantan && styles.pantan]}
      accessible
      accessibilityLabel={m.mine ? t('messages.a11yMine', { time, body: m.body }) : t('messages.a11yOther', { name, time, body: m.body })}
    >
      {m.mine ? null : (
        <Txt s={13} w={800} c={pantan ? colors.red : colors.ink2}>
          {name}
        </Txt>
      )}
      <Txt s={15} lh={1.45} c={m.mine ? colors.white : colors.ink}>
        {m.body}
      </Txt>
      <Txt s={12} c={m.mine ? colors.redTint : colors.ink2} align={m.mine ? 'right' : undefined}>
        {time}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  thread: { gap: 8 },
  bubble: { maxWidth: '86%', paddingVertical: 9, paddingHorizontal: 13, borderRadius: 16, gap: 3 },
  mine: { alignSelf: 'flex-end', backgroundColor: colors.red, borderBottomRightRadius: 4 },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.mute, borderBottomLeftRadius: 4 },
  pantan: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line },
  decision: {
    gap: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: colors.redTint,
    borderLeftWidth: 3,
    borderLeftColor: colors.red,
  },
  composer: { gap: 8 },
  input: {
    minHeight: 88,
    maxHeight: 180,
    borderWidth: 1.5,
    borderColor: colors.fieldBorder,
    borderRadius: radii.md,
    backgroundColor: colors.white,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 16,
    fontFamily: fontFamily[500],
    color: colors.ink,
  },
  sendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  send: { minWidth: 120 },
  errorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
