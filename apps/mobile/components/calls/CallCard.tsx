import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useCountdown, useNow } from "@rakazo/chat-ui/hooks";
import { accountDisplay } from "@rakazo/core";
import { timeLimitLine } from "@rakazo/i18n/billing";
import { typeScale } from "@rakazo/ui-tokens";
import { useQuery } from "@tanstack/react-query";
import { useKeepAwake } from "expo-keep-awake";
import { useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { currentSessionGeneration, subscribeSessionGeneration } from "../../lib/api/session";
import { hangUp, toggleMute, toggleTranscript, useCallSession } from "../../lib/calls/call-session";
import type { CallPhase } from "../../lib/calls/call-state";
import { useMobileTokens } from "../../lib/native/native";
import { accountRpcQuery, queryClient } from "../../lib/query/query";
import { getVoicePlaybackState, subscribeVoicePlayback } from "../../lib/voice/voice";
import { BotAvatar } from "../bots/bot-avatar";
import { GlassIconButton } from "../native/glass-icon-button";
import { GlassSurface } from "../native/glass-surface";
import type { NativeSymbol } from "../native/native-symbol";
import { AccountInitial } from "../ui/account-initial";
import { SpeechRateButton } from "../voice/speech-rate-button";
import { showsVoicePlayerBar } from "./voice-player-bar";

const BARS = [9, 15, 21, 15, 9];
const TRANSCRIPT_LINES = 4;

/** Keep the display on so the microphone stays available for the open call. */
function KeepCallAwake() {
  useKeepAwake("rakazo-call", { suppressDeactivateWarnings: true });
  return null;
}

export function CallCard() {
  const call = useCallSession();
  const playback = useSyncExternalStore(subscribeVoicePlayback, getVoicePlaybackState);
  const { t } = useLingui();
  const tokens = useMobileTokens();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  // The card stays mounted across account switches; the next account reads its own initial.
  useSyncExternalStore(subscribeSessionGeneration, currentSessionGeneration);
  const onCall = Boolean(call);
  const countdown = useCountdown(call?.endsAt);
  // Keeps the time left current until the countdown takes over.
  const now = useNow(call?.endsAt && countdown === null ? 30_000 : null);
  const timeLimit = timeLimitLine(
    countdown,
    call?.endsAt ? Math.max(0, (Date.parse(call.endsAt) - now) / 1000) : undefined,
  );
  const me = useQuery({ ...accountRpcQuery("me"), enabled: onCall }, queryClient).data;
  const initial = me ? (accountDisplay(me, t`You`).initial ?? "") : "";

  if (!call) return null;
  const recentExchanges = call.exchanges.slice(-TRANSCRIPT_LINES);
  return (
    <GlassSurface
      shape="roundedRectangle"
      style={[styles.card, { marginBottom: showsVoicePlayerBar(playback) ? 0 : insets.bottom + 8 }]}
      fallbackStyle={[
        styles.cardFallback,
        {
          backgroundColor: tokens.glassFill,
          borderColor: tokens.glassStroke,
          shadowColor: tokens.foreground,
        },
      ]}
    >
      <KeepCallAwake />
      <View style={styles.row}>
        <BotAvatar
          color={call.botColor}
          avatarSet={call.botAvatarSet}
          identity={call.botId}
          size={28}
          motion="live"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t`On a call with ${ph({ name: call.botName })}`}
          onPress={() =>
            router.push({ pathname: "/thread", params: { botId: call.botId, name: call.botName } })
          }
        >
          <Text numberOfLines={1} style={[styles.name, { color: tokens.foreground }]}>
            {call.botName}
          </Text>
        </Pressable>
        {call.reconnecting ? (
          <Text
            accessibilityLiveRegion="polite"
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            numberOfLines={1}
            style={[styles.reconnecting, { color: tokens.mutedForeground }]}
          >
            {t`Reconnecting…`}
          </Text>
        ) : (
          <Waveform phase={call.phase} />
        )}
        <AccountInitial initial={initial} />
      </View>
      {timeLimit ? (
        <Text
          accessibilityRole={countdown === null ? "text" : "timer"}
          style={[
            styles.timeLimit,
            { color: countdown === null ? tokens.mutedForeground : tokens.warning },
          ]}
        >
          {timeLimit}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <SpeechRateButton color={tokens.foreground} borderColor={tokens.border} />
        <RoundButton
          label={t`Settings`}
          ios="gearshape"
          android="settings-outline"
          color={tokens.foreground}
          border={tokens.border}
          onPress={() => router.push("/voice")}
        />
        <RoundButton
          label={t`Transcript`}
          ios="captions.bubble"
          android="chatbox-outline"
          selected={call.transcriptOpen}
          color={tokens.foreground}
          border={tokens.border}
          onPress={toggleTranscript}
        />
        <RoundButton
          label={call.muted ? t`Unmute` : t`Mute`}
          ios={call.muted ? "mic.slash" : "mic"}
          android={call.muted ? "mic-off-outline" : "mic-outline"}
          selected={call.muted}
          color={call.muted ? tokens.mutedForeground : tokens.foreground}
          border={tokens.border}
          onPress={toggleMute}
        />
        <RoundButton
          label={t`Hang up`}
          ios="phone.down.fill"
          android={{ material: "phone-hangup" }}
          color={tokens.destructiveForeground}
          border={tokens.destructiveFill}
          background={tokens.destructiveFill}
          onPress={hangUp}
        />
      </View>
      {call.transcriptOpen ? (
        <View style={[styles.transcript, { borderTopColor: tokens.border }]}>
          {Array.from({ length: TRANSCRIPT_LINES }, (_, index) => {
            const exchange = recentExchanges[index];
            return (
              <Text
                key={`transcript-${index + 1}`}
                numberOfLines={1}
                style={[
                  styles.line,
                  { color: exchange?.role === "bot" ? tokens.foreground : tokens.mutedForeground },
                ]}
              >
                {exchange?.text || " "}
              </Text>
            );
          })}
          <Text numberOfLines={1} style={[styles.line, { color: tokens.mutedForeground }]}>
            {call.caption || call.heard || " "}
          </Text>
        </View>
      ) : call.phase === "listening" && call.caption ? (
        <Text style={[styles.line, { color: tokens.mutedForeground, marginTop: 12 }]}>
          {call.caption}
        </Text>
      ) : null}
    </GlassSurface>
  );
}

function RoundButton({
  label,
  ios,
  android,
  color,
  border,
  background,
  selected,
  onPress,
}: {
  label: string;
  ios: string;
  android: ComponentProps<typeof NativeSymbol>["android"];
  color: string;
  border: string;
  background?: string;
  selected?: boolean;
  onPress: () => void;
}) {
  return (
    <GlassIconButton
      accessibilityLabel={label}
      ios={ios}
      android={android}
      size={44}
      color={color}
      tint={background}
      selected={selected}
      onPress={onPress}
      fallbackStyle={[
        styles.buttonFallback,
        { borderColor: border, backgroundColor: background ?? "transparent" },
      ]}
    />
  );
}

function Waveform({ phase }: { phase: CallPhase }) {
  const tokens = useMobileTokens();
  const reduceMotion = useReducedMotion();
  const values = useRef(BARS.map(() => new Animated.Value(0.35))).current;
  const still = phase === "thinking" || reduceMotion;

  useEffect(() => {
    if (still) {
      for (const value of values) value.setValue(0.35);
      return;
    }
    const duration = phase === "speaking" ? 300 : 600;
    const loops = values.map((value, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 90),
          Animated.timing(value, { toValue: 1, duration, useNativeDriver: true }),
          Animated.timing(value, { toValue: 0.35, duration, useNativeDriver: true }),
        ]),
      ),
    );
    for (const loop of loops) loop.start();
    return () => {
      for (const loop of loops) loop.stop();
    };
  }, [phase, still, values]);

  return (
    <View accessible={false} style={styles.waveform}>
      {BARS.map((height, index) => (
        <Animated.View
          key={`bar-${index + 1}`}
          style={{
            width: 3,
            height,
            borderRadius: 2,
            backgroundColor: still ? tokens.mutedForeground : tokens.foreground,
            transform: [{ scaleY: values[index] ?? 1 }],
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: "center",
    width: 320,
    maxWidth: "100%",
    marginTop: 8,
    padding: 12,
  },
  cardFallback: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  name: { ...typeScale.cardTitle, maxWidth: 110, writingDirection: "auto" },
  waveform: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  reconnecting: { ...typeScale.secondary, flex: 1, textAlign: "center" },
  timeLimit: { ...typeScale.secondary, textAlign: "center", fontVariant: ["tabular-nums"] },
  actions: { flexDirection: "row", justifyContent: "center", gap: 12, marginTop: 12 },
  buttonFallback: { borderWidth: StyleSheet.hairlineWidth },
  transcript: { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, gap: 5 },
  line: { ...typeScale.secondary, writingDirection: "auto" },
});
