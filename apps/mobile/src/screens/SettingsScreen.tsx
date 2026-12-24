import React, { useEffect, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ScrollView, Alert, StyleSheet } from "react-native";
import { COLORS } from "../theme";
import {
  getApiBaseUrl,
  setApiBaseUrl,
  clearSession,
  type MobileSession,
} from "../services/api";

interface SettingsScreenProps {
  session: MobileSession | null;
  onSignedOut: () => void;
}

export function SettingsScreen({ session, onSignedOut }: SettingsScreenProps) {
  const [apiUrl, setApiUrl] = useState("");

  useEffect(() => {
    getApiBaseUrl().then(setApiUrl);
  }, []);

  async function handleSaveUrl() {
    await setApiBaseUrl(apiUrl);
    Alert.alert("Saved", "Backend API URL updated.");
  }

  async function handleLogout() {
    await clearSession();
    onSignedOut();
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.h1}>My Card & Settings</Text>

      {/* Digital Visiting Card Preview */}
      <View style={styles.cardPreview}>
        <Text style={styles.cardEyebrow}>VIMS DIGITAL VISITING CARD</Text>
        <Text style={styles.cardName}>{session?.user.name || "Not signed in yet"}</Text>
        <Text style={styles.cardRole}>
          {session?.user.designation || "Scan an Event QR to create your card"}
          {session?.user.company ? ` · ${session.user.company}` : ""}
        </Text>
        {session?.user.email && <Text style={styles.cardMeta}>✉️  {session.user.email}</Text>}
        {session?.user.phone && <Text style={styles.cardMeta}>📞  {session.user.phone}</Text>}
        {session?.user.city && <Text style={styles.cardMeta}>📍  {session.user.city}</Text>}
      </View>

      {/* Backend API URL Setting */}
      <View style={styles.box}>
        <Text style={styles.boxTitle}>Backend Server URL</Text>
        <Text style={styles.boxSub}>
          Point to your Cloudflare Tunnel HTTPS URL or production API (`https://se.vimsenterprise.com/api/v1`).
        </Text>
        <TextInput
          style={styles.input}
          value={apiUrl}
          onChangeText={setApiUrl}
          autoCapitalize="none"
          placeholder="https://.../api/v1"
        />
        <TouchableOpacity style={styles.saveBtn} onPress={handleSaveUrl}>
          <Text style={styles.saveBtnText}>Save Server URL</Text>
        </TouchableOpacity>
      </View>

      {session && (
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Sign Out of Event</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 18, paddingBottom: 110, gap: 16 },
  h1: { fontSize: 22, fontWeight: "800", color: COLORS.text },
  cardPreview: {
    backgroundColor: "#1E3A8A",
    borderRadius: 24,
    padding: 20,
    gap: 6,
  },
  cardEyebrow: { fontSize: 10, fontWeight: "800", color: "#93C5FD", letterSpacing: 1 },
  cardName: { fontSize: 22, fontWeight: "800", color: "#FFF", marginTop: 4 },
  cardRole: { fontSize: 13.5, color: "rgba(255,255,255,0.85)", marginBottom: 8 },
  cardMeta: { fontSize: 13, color: "rgba(255,255,255,0.9)" },
  box: { backgroundColor: COLORS.card, borderRadius: 20, padding: 16, gap: 8 },
  boxTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  boxSub: { fontSize: 12, color: COLORS.textMuted },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 13,
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: "center",
    marginTop: 4,
  },
  saveBtnText: { color: "#FFF", fontSize: 14, fontWeight: "800" },
  logoutBtn: {
    backgroundColor: COLORS.coralSoft,
    borderWidth: 1,
    borderColor: COLORS.coralBorder,
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: "center",
  },
  logoutText: { color: COLORS.coral, fontSize: 14, fontWeight: "800" },
});
