import { useLingui } from "@lingui/react/macro";
import type { AccountChatPreferencesPatch } from "@rakazo/contracts";
import { APP_LOCALE_LABELS } from "@rakazo/core";
import { serverAdminCopy } from "@rakazo/i18n/server-admin";
import * as Clipboard from "expo-clipboard";
import * as Notifications from "expo-notifications";
import { useFocusEffect, useIsFocused, useRouter } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Alert, AppState, Platform, View } from "react-native";
import { supportsComposerHardwareEnter } from "../../components/composer/composer-keyboard";
import { NativeSegmentedControl } from "../../components/native/native-segmented-control";
import {
  SettingsGroup,
  SettingsLabel,
  SettingsRow,
  SettingsSwitch,
} from "../../components/settings/settings-group";
import { SettingsScreen } from "../../components/settings/settings-screen";
import { currentApiBase, selectedSpaceId } from "../../lib/api/api";
import { useLiveStream } from "../../lib/api/roster-signals";
import { loadSessionToken } from "../../lib/api/session";
import {
  getCachedAppearancePreference,
  setAppearancePreference,
} from "../../lib/appearance/appearance";
import {
  setComposerEnterToSendPreference,
  useComposerHardwareEnterPreference,
} from "../../lib/composer/composer-enter-to-send-preference";
import { useUiLocale } from "../../lib/i18n/i18n";
import {
  getHapticsEnabled,
  loadHapticsPreference,
  setHapticsEnabled,
  subscribeHaptics,
} from "../../lib/native/haptics";
import { useThemedStyles } from "../../lib/native/native";
import {
  DEFAULT_LIVE_NOTIFICATION_SETTINGS,
  getLiveNotificationSettings,
  openLiveNotificationSettings,
  setLiveNotificationSettings,
} from "../../lib/notifications/live-notifications";
import { registerPushToken } from "../../lib/notifications/push";
import {
  getCachedRemoteImagesEnabled,
  setRemoteImagesPreference,
  subscribeRemoteImages,
} from "../../lib/preferences/remote-images-preference";
import { accountRpcQuery, queryClient, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { ACCOUNT_SETTINGS } from "../../lib/query/settings-target";
import { createSettingsPageStyles } from "../../lib/settings/settings-page-styles";
import { useOrganizations } from "../../lib/spaces/organizations";

let hapticsSaveVersion = 0;

export default function General() {
  const { t } = useLingui();
  const locale = useUiLocale();
  const router = useRouter();
  const styles = useThemedStyles(createSettingsPageStyles);
  // Read on every visit, so a failed read retries when the page is shown again.
  const organizations = useOrganizations().data?.organizations;
  const meRead = accountRpcQuery("me");
  const { data: me, isLoading: loadingAccount } = useScreenQuery(meRead);
  const admin = me?.serverAdminSetup && serverAdminCopy(me.serverAdminSetup, me.email);
  useLiveStream(useIsFocused());
  const chatSave = useSave({
    target: ACCOUNT_SETTINGS,
    save: async (chatPreferences: AccountChatPreferencesPatch, send) => {
      queryClient.setQueryData(
        meRead.queryKey,
        await send("preferences/update", { chatPreferences }),
      );
    },
    stale: [meRead.queryKey],
    onFailed: () => Alert.alert(t`Could not save`),
  });
  const appearance = getCachedAppearancePreference();
  const enterToSend = useComposerHardwareEnterPreference();
  const chatSaveDisabled = loadingAccount || chatSave.pending;
  const loadRemoteImages = useSyncExternalStore(
    subscribeRemoteImages,
    getCachedRemoteImagesEnabled,
    () => false,
  );
  const hapticsEnabled = useSyncExternalStore(
    subscribeHaptics,
    getHapticsEnabled,
    getHapticsEnabled,
  );
  const [notificationPermission, setNotificationPermission] = useState<string | null>(null);

  function updateHaptics(value: boolean) {
    const version = ++hapticsSaveVersion;
    const isCurrent = () => version === hapticsSaveVersion && getHapticsEnabled() === value;
    void setHapticsEnabled(value).catch(() => {
      if (!isCurrent()) return;
      Alert.alert(t`Haptics`, t`Could not save`, [
        { text: t`Cancel`, style: "cancel" },
        {
          text: t`Retry`,
          onPress: () => {
            if (isCurrent()) updateHaptics(value);
          },
        },
      ]);
    });
  }

  useEffect(() => {
    if (Platform.OS !== "android") return;
    void Promise.all([getLiveNotificationSettings(), loadSessionToken()])
      .then(([settings, token]) =>
        setLiveNotificationSettings(
          { ...DEFAULT_LIVE_NOTIFICATION_SETTINGS, ...settings, liveConnection: true },
          currentApiBase(),
          token ?? "",
          selectedSpaceId() ?? "",
        ),
      )
      .catch(() => undefined);
    void registerPushToken();
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadHapticsPreference();
    }, []),
  );

  // Granting notifications in system settings leaves this screen mounted, so the
  // row would keep saying blocked until the app comes back to the foreground.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      let active = true;
      const read = () => {
        void Notifications.getPermissionsAsync()
          .then((permission) => {
            if (active) setNotificationPermission(permission.status);
          })
          .catch(() => undefined);
      };
      read();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") read();
      });
      return () => {
        active = false;
        subscription.remove();
      };
    }, []),
  );

  return (
    <SettingsScreen>
      <View accessibilityLabel={t`Appearance`} style={styles.section}>
        <SettingsLabel>{t`Appearance`}</SettingsLabel>
        <NativeSegmentedControl
          accessibilityLabel={t`Appearance`}
          onChange={(value) => void setAppearancePreference(value)}
          options={[
            { value: "system", label: t`System` },
            { value: "light", label: t`Light` },
            { value: "dark", label: t`Dark` },
          ]}
          value={appearance}
        />
      </View>

      {admin ? (
        <SettingsGroup>
          <SettingsRow
            title={admin.title}
            detail={admin.detail}
            onPress={
              admin.command
                ? () => {
                    const command = admin.command;
                    if (!command) return;
                    Alert.alert(admin.action, [admin.instructions, command].join("\n\n"), [
                      { text: t`Cancel`, style: "cancel" },
                      {
                        text: t`Copy command`,
                        onPress: () =>
                          void Clipboard.setStringAsync(command).catch(() =>
                            Alert.alert(t`Couldn't copy command`),
                          ),
                      },
                    ]);
                  }
                : undefined
            }
            chevron={admin.command ? "right" : undefined}
          />
        </SettingsGroup>
      ) : null}
      <SettingsGroup>
        <SettingsRow
          accessibilityRole="button"
          accessibilityLabel={t`Language`}
          accessibilityValue={{ text: APP_LOCALE_LABELS[locale] }}
          chevron="right"
          onPress={() => router.push("/language")}
          title={t`Language`}
          value={APP_LOCALE_LABELS[locale]}
        />
        <SettingsSwitch label={t`Haptics`} value={hapticsEnabled} onChange={updateHaptics} />
      </SettingsGroup>

      {Platform.OS === "android" && notificationPermission === "denied" ? (
        <SettingsGroup accessibilityLabel={t`Notifications`} label={t`Notifications`}>
          <SettingsRow
            accessibilityRole="button"
            detail={t`Android blocked notifications.`}
            onPress={() => void openLiveNotificationSettings()}
            title={t`Notifications`}
          />
        </SettingsGroup>
      ) : null}

      {organizations &&
      organizations.length > 1 &&
      me?.chatPreferences?.unifiedInbox !== undefined ? (
        <SettingsGroup label={t`Inbox`}>
          <SettingsSwitch
            label={t`Unified inbox`}
            value={me.chatPreferences.unifiedInbox}
            disabled={chatSaveDisabled}
            onChange={(unifiedInbox) => chatSave.run({ unifiedInbox })}
          />
        </SettingsGroup>
      ) : null}
      <SettingsGroup>
        {supportsComposerHardwareEnter ? (
          <SettingsSwitch
            label={t`Send with Enter`}
            detail={t`Hardware keyboard`}
            value={enterToSend}
            onChange={(checked) => void setComposerEnterToSendPreference(checked)}
          />
        ) : null}
        <SettingsSwitch
          label={t`Load web images automatically`}
          value={loadRemoteImages}
          onChange={(checked) => void setRemoteImagesPreference(checked ? "on" : "off")}
        />
        {me?.chatPreferences?.openLinksWithoutPrompt === undefined ? null : (
          <SettingsSwitch
            label={t`Open links without asking`}
            detail={t`A link from a bot can lead somewhere other than it shows.`}
            value={me.chatPreferences.openLinksWithoutPrompt}
            disabled={chatSaveDisabled}
            onChange={(openLinksWithoutPrompt) => chatSave.run({ openLinksWithoutPrompt })}
          />
        )}
        <SettingsRow
          accessibilityRole="button"
          chevron="right"
          onPress={() => router.push("/agent-import")}
          title={t`Import an agent`}
        />
      </SettingsGroup>
    </SettingsScreen>
  );
}
