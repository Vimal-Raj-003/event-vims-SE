import React, { useEffect, useState } from "react";
import { SafeAreaView, View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { StatusBar } from "expo-status-bar";
import { COLORS } from "./src/theme";
import { getSession, type MobileSession } from "./src/services/api";
import { HomeScreen } from "./src/screens/HomeScreen";
import { ScanScreen } from "./src/screens/ScanScreen";
import { NetworkScreen } from "./src/screens/NetworkScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";

type TabKey = "home" | "network" | "scan" | "settings";

const DEFAULT_EVENT_ID = "cmy1cvwfh0002v7xgwk0x20tp";
const DEFAULT_EVENT_NAME = "VIMS Demo Summit 2026";

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: "home", label: "Home", icon: "🏠" },
  { key: "network", label: "Network", icon: "🤝" },
  { key: "scan", label: "Scan", icon: "📸" },
  { key: "settings", label: "Settings", icon: "⚙️" },
];

export default function App() {
  const [tab, setTab] = useState<TabKey>("home");
  const [session, setSession] = useState<MobileSession | null>(null);

  useEffect(() => {
    getSession().then(setSession);
  }, []);

  const activeEventId = session?.eventId || DEFAULT_EVENT_ID;
  const activeEventName = session?.eventName || DEFAULT_EVENT_NAME;

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />

      <View style={styles.screenWrap}>
        {tab === "home" && (
          <HomeScreen
            session={session}
            onGoScan={() => setTab("scan")}
            onGoNetwork={() => setTab("network")}
            onGoSettings={() => setTab("settings")}
          />
        )}
        {tab === "scan" && (
          <ScanScreen
            defaultEventId={activeEventId}
            defaultEventName={activeEventName}
            onOnboardComplete={(s) => {
              setSession(s);
              setTab("home");
            }}
          />
        )}
        {tab === "network" && (
          <NetworkScreen eventId={activeEventId} eventName={activeEventName} />
        )}
        {tab === "settings" && (
          <SettingsScreen
            session={session}
            onSignedOut={() => {
              setSession(null);
              setTab("home");
            }}
          />
        )}
      </View>

      {/* Bottom Tab Bar (matches DriveGuard soft-blue active pill design) */}
      <View style={styles.tabBar}>
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTab(t.key)}
              style={[styles.tabItem, active && styles.tabItemActive]}
              activeOpacity={0.8}
            >
              <Text style={styles.tabIcon}>{t.icon}</Text>
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  screenWrap: { flex: 1 },
  tabBar: {
    flexDirection: "row",
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: 16,
    gap: 2,
  },
  tabItemActive: {
    backgroundColor: COLORS.primarySoft,
  },
  tabIcon: { fontSize: 18 },
  tabLabel: { fontSize: 11, fontWeight: "700", color: COLORS.textMuted },
  tabLabelActive: { color: COLORS.primary },
});
