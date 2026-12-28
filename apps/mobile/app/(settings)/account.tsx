import { ph } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { WorkspaceAppDescriptor, WorkspaceAppId } from "@rakazo/contracts";
import { enabledWorkspaceApps, SELF_HOST_URL } from "@rakazo/contracts";
import { accountDisplay } from "@rakazo/core";
import type { Href } from "expo-router";
import { useFocusEffect, useRouter } from "expo-router";
import type { ComponentProps } from "react";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAccountSwitching } from "../../components/inbox/account-switching";
import { OrganizationRowMenu } from "../../components/inbox/organization-menu";
import { NativeActionButton } from "../../components/native/native-action-button";
import { NativeSymbol } from "../../components/native/native-symbol";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitch,
  useStackedSettings,
} from "../../components/settings/settings-group";
import { SpendingLimitRow, useSpendingStatus } from "../../components/settings/spending-limit-row";
import { AccountInitial } from "../../components/ui/account-initial";
import { AppMark } from "../../components/ui/app-mark";
import { RowMenu } from "../../components/ui/row-menu";
import { currentApiBase, rpc } from "../../lib/api/api";
import { displaySavedServer } from "../../lib/api/endpoint";
import type { MobileMe } from "../../lib/api/mobile-types";
import {
  ADD_ACCOUNT,
  accountTitle,
  addAccountAction,
  otherAccounts,
} from "../../lib/api/server-menu";
import {
  currentSessionAccount,
  parkedAccounts,
  subscribeParkedAccounts,
} from "../../lib/api/server-sessions";
import { errorText } from "../../lib/api/user-error";
import { signOut } from "../../lib/auth/api-auth";
import { replaceWithSignIn } from "../../lib/auth/auth-routing";
import { selfHosted, showSelfHostedSupport } from "../../lib/billing/self-hosted-support";
import { endCallBeforeSessionEnd } from "../../lib/calls/call-session";
import { appUsageSupported } from "../../lib/devices/app-usage";
import { useSideInsets } from "../../lib/layout/side-insets";
import { native, useMobileTokens, useThemedStyles } from "../../lib/native/native";
import { WORKSPACE_APP_META } from "../../lib/navigation/workspace-apps";
import { formatUpdateLabel, getAppVersionInfo } from "../../lib/platform/app-version";
import { openExternalUrl } from "../../lib/platform/open-url";
import { openWriteReview, writeReviewUrl } from "../../lib/platform/store-review";
import { openStoreListing, useStoreUpdateAvailable } from "../../lib/platform/store-update";
import { allAccounts, useAllAccounts } from "../../lib/preferences/all-accounts";
import {
  isSettingsReturnPath,
  openFromSettings,
  useRestoreSpaces,
} from "../../lib/settings/back-to-settings";
import { createSettingsPageStyles } from "../../lib/settings/settings-page-styles";
import { isSettingsLink, openFromSettingsSheet } from "../../lib/settings/settings-sheet";
import { activeOrganization, useOrganizations } from "../../lib/spaces/organizations";
import { confirmUnsentSendLoss } from "../../lib/thread/send/unsent-send-warning";

const ACCOUNT_SETTINGS_ACTION = "account-settings";

type Icon = Pick<ComponentProps<typeof NativeSymbol>, "ios" | "android">;
type SettingsLink = { title: string; href: Href; icon: Icon };

/** The settings hub: the account, then settings in web nav order, shortcuts, billing and support. */
export default function Account() {
  useRestoreSpaces();
  const sideInsets = useSideInsets();
  const { t } = useLingui();
  const router = useRouter();
  const tokens = useMobileTokens();
  const [me, setMe] = useState<MobileMe | null>(null);
  const parked = useSyncExternalStore(subscribeParkedAccounts, parkedAccounts);
  const current = currentApiBase();
  const signedIn = useSyncExternalStore(subscribeParkedAccounts, () =>
    currentSessionAccount(current),
  );
  const others = otherAccounts(current, signedIn, parked);
  const showAll = useAllAccounts();
  const severalAccounts = others.length > 0;
  // A switch lands in the other account's inbox; this page showed the previous one.
  const accountSwitching = useAccountSwitching(current, signedIn, () => router.dismissTo("/"));
  const account = accountDisplay(me ?? {}, t`Your account`);
  const [signingOut, setSigningOut] = useState(false);
  // Held from the tap, so a second tap while the unsent-message check runs starts nothing.
  const signOutStarted = useRef(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  // Messaging appears only on servers that have a chat app connected, as on web.
  const [messagingEnabled, setMessagingEnabled] = useState(false);
  const stacked = useStackedSettings();
  const styles = useThemedStyles(createAccountStyles);
  const versionInfo = getAppVersionInfo();
  const updateLabel = formatUpdateLabel(versionInfo.update);
  const versionAccessibility = [versionInfo.nativeLabel, updateLabel].filter(Boolean).join(". ");
  const storeUpdateAvailable = useStoreUpdateAvailable();
  const spending = useSpendingStatus();
  const organizations = useOrganizations().data;

  const icon = ({ ios, android }: Icon) => (
    <NativeSymbol ios={ios} android={android} color={tokens.mutedForeground} />
  );
  const settingsLink = ({ title, href, icon: glyph }: SettingsLink) => (
    <SettingsRow
      key={typeof href === "string" ? href : href.pathname}
      accessibilityRole="button"
      chevron="right"
      disabled={signingOut}
      leading={icon(glyph)}
      onPress={() => {
        if (isSettingsReturnPath(href)) {
          openFromSettings(router, { pathname: href }, "/account");
        } else if (typeof href === "string" && isSettingsLink(href)) {
          router.push(href);
        } else {
          openFromSettingsSheet(router, href);
        }
      }}
      title={title}
    />
  );

  // Read on every visit, so a name changed on the Account page shows on return.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void rpc("me")
        .then((next) => {
          if (active) setMe(next);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  // Checked on every visit, so a failed check never hides Messaging for good.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void rpc("messaging/status")
        .then((status) => {
          if (active) setMessagingEnabled(status.enabled);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }, []),
  );

  async function handleSignOut() {
    // Never alongside a switch, which is parking and adopting sessions.
    if (signOutStarted.current || !accountSwitching.canAct()) return;
    signOutStarted.current = true;
    if (!(await confirmUnsentSendLoss("sign-out"))) {
      signOutStarted.current = false;
      return;
    }
    setSigningOut(true);
    setSignOutError(null);
    try {
      // Hang up while the session still exists, so the server records the call's end.
      await endCallBeforeSessionEnd();
      await signOut({ allAccounts: severalAccounts });
      replaceWithSignIn();
    } catch (err) {
      setSignOutError(errorText(err, t`Could not sign out`));
      setSigningOut(false);
      signOutStarted.current = false;
    }
  }

  const shortcuts: SettingsLink[] = [
    {
      title: t`Integrations`,
      href: "/integrations",
      icon: { ios: "puzzlepiece.extension", android: "extension-puzzle-outline" },
    },
    {
      title: t`Artifacts`,
      href: "/artifacts",
      icon: { ios: "folder", android: "folder-outline" },
    },
    {
      title: t`Pages shared with you`,
      href: "/shared-pages",
      icon: { ios: "doc.on.doc", android: "documents-outline" },
    },
    ...enabledWorkspaceApps(me?.labs, { showCollections: true }).map(
      (app: WorkspaceAppDescriptor) => {
        const meta = WORKSPACE_APP_META[app.id as WorkspaceAppId];
        return {
          title: meta.label(),
          href: app.mobilePath as Href,
          icon: { ios: meta.ios, android: meta.android },
        };
      },
    ),
  ];

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={[styles.content, stacked && styles.compactContent]}
        contentInsetAdjustmentBehavior="automatic"
      >
        <SettingsGroup>
          <RowMenu
            key="profile"
            actions={[
              { id: ACCOUNT_SETTINGS_ACTION, title: t`Account settings`, image: "gearshape" },
              addAccountAction(t`Add account…`),
            ]}
            onAction={(action) => {
              if (signOutStarted.current || !accountSwitching.canAct()) return;
              if (action === ACCOUNT_SETTINGS_ACTION) router.push("/profile");
              else if (action === ADD_ACCOUNT) void accountSwitching.addAccount();
            }}
          >
            <SettingsRow
              accessible
              accessibilityRole="button"
              accessibilityLabel={t`${ph({ name: account.label })}: account settings or add an account`}
              accessibilityState={severalAccounts ? { selected: true } : undefined}
              chevron="down"
              detail={me?.email && account.label !== me.email ? me.email : undefined}
              dimmed={accountSwitching.switching}
              prominent
              leading={
                severalAccounts ? <AccountInitial initial={account.initial ?? "?"} /> : undefined
              }
              title={account.label}
            />
          </RowMenu>
          {others.map((other) => (
            <SettingsRow
              key={`${other.apiBase}\n${other.userId}`}
              accessibilityLabel={t`Switch to ${ph({ account: accountTitle(other) })}`}
              detail={other.apiBase === current ? undefined : displaySavedServer(other.apiBase)}
              dimmed={accountSwitching.switching}
              disabled={signingOut}
              leading={<AccountInitial initial={accountDisplay(other, "?").initial ?? "?"} />}
              onPress={() => {
                if (signOutStarted.current || !accountSwitching.canAct()) return;
                void accountSwitching.switchToAccount(other);
              }}
              title={other.email}
            />
          ))}
          {severalAccounts ? (
            <SettingsSwitch
              label={t`Show all accounts in inbox`}
              value={showAll}
              onChange={(value) => void allAccounts.set(value)}
            />
          ) : null}
        </SettingsGroup>

        <SettingsGroup>
          {[
            {
              title: t`General`,
              href: "/general",
              icon: { ios: "gearshape", android: "settings-outline" },
            } as const,
          ].map(settingsLink)}
          {settingsLink({
            title: t`Vault`,
            href: "/vault",
            icon: { ios: "key", android: "key-outline" },
          })}
          {me?.paymentWalletProvider
            ? settingsLink({
                title: t`Wallet`,
                href: "/wallet",
                icon: { ios: "wallet.pass", android: "wallet-outline" },
              })
            : null}
          {spending?.shown ? (
            <SpendingLimitRow
              key="spending-limit"
              status={spending}
              disabled={signingOut}
              leading={icon({ ios: "dollarsign.circle", android: "cash-outline" })}
            />
          ) : null}
          {settingsLink({
            title: t`Computers`,
            href: "/computers",
            icon: { ios: "desktopcomputer", android: "desktop-outline" },
          })}
          {appUsageSupported
            ? settingsLink({
                title: t`This phone`,
                href: "/this-phone",
                icon: { ios: "iphone", android: "phone-portrait-outline" },
              })
            : null}
        </SettingsGroup>

        <SettingsGroup>
          {organizations ? (
            <OrganizationRowMenu
              key="organization"
              list={organizations}
              onCreate={() => openFromSettingsSheet(router, "/new-organization")}
              onSettings={() => router.push("/organization")}
            >
              <SettingsRow
                accessible
                accessibilityRole="button"
                accessibilityLabel={t`Organization`}
                accessibilityValue={{ text: activeOrganization(organizations)?.name }}
                chevron="down"
                leading={icon({ ios: "building.2", android: "business-outline" })}
                title={t`Organization`}
                value={activeOrganization(organizations)?.name}
              />
            </OrganizationRowMenu>
          ) : null}
          {settingsLink({
            title: t`Spaces`,
            href: "/spaces",
            icon: { ios: "square.stack", android: "layers-outline" },
          })}
        </SettingsGroup>

        {messagingEnabled ? (
          <SettingsGroup>
            {settingsLink({
              title: t`Messaging`,
              href: "/messaging",
              icon: { ios: "message", android: "chatbubble-outline" },
            })}
          </SettingsGroup>
        ) : null}

        <SettingsGroup>{shortcuts.map(settingsLink)}</SettingsGroup>

        {me?.billingEnabled ? (
          <SettingsGroup>
            {settingsLink({
              title: t`Billing`,
              href: "/billing",
              icon: { ios: "creditcard", android: "card-outline" },
            })}
          </SettingsGroup>
        ) : null}

        {selfHosted() || writeReviewUrl() ? (
          <SettingsGroup>
            {selfHosted() ? (
              <>
                <SettingsRow
                  accessibilityRole="link"
                  title={t`Self-hosting guide`}
                  onPress={() => void openExternalUrl(`${SELF_HOST_URL}/#configure-and-operate`)}
                />
                <SettingsRow
                  accessibilityRole="button"
                  leading={icon({ ios: "heart", android: "heart-outline" })}
                  title={t`Support ALMA`}
                  onPress={showSelfHostedSupport}
                />
              </>
            ) : null}
            {writeReviewUrl() ? (
              <SettingsRow
                accessibilityRole="button"
                leading={icon({ ios: "star", android: "star-outline" })}
                title={t`Rate ALMA`}
                onPress={openWriteReview}
              />
            ) : null}
          </SettingsGroup>
        ) : null}

        <View style={styles.section}>
          <NativeActionButton
            disabled={signingOut}
            fill
            label={severalAccounts ? t`Sign out of all accounts` : t`Sign out`}
            onPress={() => void handleSignOut()}
            prominence="secondary"
          />
          {signOutError ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {signOutError}
            </Text>
          ) : null}
        </View>

        <View style={styles.about}>
          <AppMark />
          {versionInfo.nativeLabel || updateLabel ? (
            <View
              accessibilityLabel={versionAccessibility}
              accessibilityRole="summary"
              style={styles.versionFooter}
            >
              {versionInfo.nativeLabel ? (
                <Text style={styles.versionLine}>{versionInfo.nativeLabel}</Text>
              ) : null}
              {updateLabel ? <Text style={styles.versionLine}>{updateLabel}</Text> : null}
            </View>
          ) : null}
          {storeUpdateAvailable ? (
            <NativeActionButton
              label={t`Update`}
              onPress={openStoreListing}
              prominence="secondary"
              size="compact"
              style={styles.updateButton}
            />
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function createAccountStyles() {
  return StyleSheet.create({
    ...createSettingsPageStyles(),
    about: {
      alignItems: "center",
      gap: 16,
      paddingTop: 8,
      paddingBottom: 22,
    },
    versionFooter: {
      alignItems: "center",
    },
    updateButton: {
      alignSelf: "center",
    },
    versionLine: {
      color: native.secondaryLabel,
      fontSize: 13,
      textAlign: "center",
    },
  });
}
