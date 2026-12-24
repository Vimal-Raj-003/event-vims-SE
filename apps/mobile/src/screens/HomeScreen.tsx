import React from "react";
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from "react-native";
import { COLORS } from "../theme";
import type { MobileSession } from "../services/api";

interface HomeScreenProps {
  session: MobileSession | null;
  onGoScan: () => void;
  onGoNetwork: () => void;
  onGoSettings: () => void;
}

export function HomeScreen({
  session,
  onGoScan,
  onGoNetwork,
  onGoSettings,
}: HomeScreenProps) {
  const displayName = session?.user.name || "Abilasri";
  const initial = displayName.trim().charAt(0).toUpperCase() || "V";
  const eventName = session?.eventName || "VIMS Demo Summit 2026";
  const completeness = session?.user.completeness ?? 100;
  const connectionsSent = session?.connectionsSentCount ?? 0;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Top Greeting Header (matches DriveGuard reference) */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.avatarRing}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarText}>{initial}</Text>
            </View>
          </View>
          <View>
            <Text style={styles.greeting}>Hello, {displayName} 👋</Text>
            <Text style={styles.subtitle}>Network Smart, Stay Connected!</Text>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.qrPill} onPress={onGoScan} activeOpacity={0.8}>
            <Text style={styles.qrPillText}>⚡ QR</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.bellBtn} onPress={onGoNetwork} activeOpacity={0.8}>
            <Text style={styles.bellIcon}>🔔</Text>
            <View style={styles.bellDot} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Hero Event Banner Card */}
      <View style={styles.heroCard}>
        <View style={styles.heroBadge}>
          <View style={styles.liveDot} />
          <Text style={styles.heroBadgeText}>LIVE • {eventName}</Text>
        </View>
        <View style={styles.heroBody}>
          <Text style={styles.heroTitle}>Event Community</Text>
          <Text style={styles.heroSub}>
            Scan visiting cards with Smart OCR & connect with verified attendees inside this event.
          </Text>
        </View>
      </View>

      {/* Emerald Status Card ("All Good!" style) */}
      <View style={styles.statusCard}>
        <View style={styles.statusIconBox}>
          <Text style={styles.statusIcon}>✓</Text>
        </View>
        <View style={styles.statusTextWrap}>
          <Text style={styles.statusTitle}>
            {session ? "Profile Active!" : "Ready to Join!"}
          </Text>
          <Text style={styles.statusSub}>
            {session
              ? `${session.user.designation || "Attendee"} • Smart OCR Ready`
              : "Scan event QR or visiting card • OCR Ready"}
          </Text>
        </View>
      </View>

      {/* Primary Royal Blue Pill CTA Button ("Start Driving" style) */}
      <TouchableOpacity style={styles.primaryCta} onPress={onGoScan} activeOpacity={0.88}>
        <Text style={styles.primaryCtaText}>📸  Scan Event QR / Visiting Card</Text>
      </TouchableOpacity>

      {/* Secondary Action Card ("Where are you going?" style) */}
      <TouchableOpacity style={styles.actionCard} onPress={onGoNetwork} activeOpacity={0.85}>
        <View style={styles.actionIconBox}>
          <Text style={styles.actionIcon}>🤝</Text>
        </View>
        <View style={styles.actionTextWrap}>
          <Text style={styles.actionTitle}>Who do you want to connect?</Text>
          <Text style={styles.actionSub}>
            Browse Software, Logistics & Top Rated profiles in this event
          </Text>
        </View>
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>

      {/* Today's Event Summary Card */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Today&apos;s Event Summary</Text>
        <TouchableOpacity onPress={onGoNetwork}>
          <Text style={styles.sectionLink}>View Network →</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.summaryCard}>
        <View style={styles.statsRow}>
          <View style={styles.statCol}>
            <Text style={styles.statIcon}>🤝</Text>
            <Text style={styles.statValue}>{connectionsSent}</Text>
            <Text style={styles.statLabel}>Requests Sent</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statCol}>
            <Text style={styles.statIcon}>⭐</Text>
            <Text style={styles.statValue}>{completeness >= 85 ? "Top" : "Std"}</Text>
            <Text style={styles.statLabel}>Rated Status</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statCol}>
            <Text style={styles.statIcon}>✅</Text>
            <Text style={styles.statValue}>{completeness}%</Text>
            <Text style={styles.statLabel}>Profile Score</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.summaryFooter} onPress={onGoSettings} activeOpacity={0.8}>
          <Text style={styles.summaryFooterText}>
            🪪  Tap to inspect your Digital Visiting Card & Privacy
          </Text>
          <Text style={styles.chevronSmall}>›</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 18, paddingBottom: 110 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatarRing: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.card,
  },
  avatarCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#FFF", fontSize: 16, fontWeight: "800" },
  greeting: { fontSize: 18, fontWeight: "800", color: COLORS.text },
  subtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  qrPill: {
    backgroundColor: COLORS.coralSoft,
    borderWidth: 1,
    borderColor: COLORS.coralBorder,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  qrPillText: { color: COLORS.coral, fontSize: 12, fontWeight: "800" },
  bellBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 2,
  },
  bellIcon: { fontSize: 16 },
  bellDot: {
    position: "absolute",
    top: 9,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.coral,
  },
  heroCard: {
    backgroundColor: "#1E3A8A",
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    shadowColor: "#1D4ED8",
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 4,
  },
  heroBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.92)",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 16,
  },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: COLORS.emerald },
  heroBadgeText: { fontSize: 11, fontWeight: "800", color: COLORS.text },
  heroBody: { gap: 4 },
  heroTitle: { fontSize: 22, fontWeight: "800", color: "#FFFFFF" },
  heroSub: { fontSize: 12.5, color: "rgba(255,255,255,0.82)", lineHeight: 18 },
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
    borderRadius: 20,
    padding: 15,
    marginBottom: 14,
  },
  statusIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.emerald,
    alignItems: "center",
    justifyContent: "center",
  },
  statusIcon: { color: "#FFF", fontSize: 20, fontWeight: "900" },
  statusTextWrap: { flex: 1 },
  statusTitle: { fontSize: 16, fontWeight: "800", color: COLORS.text },
  statusSub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  primaryCta: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.35,
    shadowRadius: 12,
    elevation: 5,
  },
  primaryCtaText: { color: "#FFF", fontSize: 15.5, fontWeight: "800", letterSpacing: 0.2 },
  actionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 15,
    marginBottom: 20,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  actionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  actionIcon: { fontSize: 20 },
  actionTextWrap: { flex: 1 },
  actionTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  actionSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  chevron: { fontSize: 24, color: COLORS.primary, fontWeight: "600" },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  sectionLink: { fontSize: 13, fontWeight: "700", color: COLORS.primary },
  summaryCard: {
    backgroundColor: COLORS.card,
    borderRadius: 22,
    padding: 16,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 2,
  },
  statsRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingVertical: 6 },
  statCol: { alignItems: "center", flex: 1 },
  statIcon: { fontSize: 18, marginBottom: 4 },
  statValue: { fontSize: 19, fontWeight: "800", color: COLORS.text },
  statLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  statDivider: { width: 1, height: 38, backgroundColor: COLORS.border },
  summaryFooter: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  summaryFooterText: { fontSize: 12, fontWeight: "600", color: COLORS.text },
  chevronSmall: { fontSize: 18, color: COLORS.textMuted },
});
