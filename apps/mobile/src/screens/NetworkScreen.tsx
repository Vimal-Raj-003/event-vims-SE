import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from "react-native";
import { COLORS, CATEGORIES } from "../theme";
import { fetchPreviewAttendees, type PreviewAttendee } from "../services/api";

interface NetworkScreenProps {
  eventId: string;
  eventName: string;
}

export function NetworkScreen({ eventId, eventName }: NetworkScreenProps) {
  const [category, setCategory] = useState("All");
  const [search, setSearch] = useState("");
  const [attendees, setAttendees] = useState<PreviewAttendee[]>([]);
  const [loading, setLoading] = useState(true);
  const [requestedIds, setRequestedIds] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchPreviewAttendees(eventId, category, search)
      .then((list) => {
        if (active) setAttendees(list);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, category, search]);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.h1}>Event Community</Text>
      <Text style={styles.sub}>
        {eventName} · Only attendees registered for this event are visible here.
      </Text>

      <TextInput
        style={styles.searchInput}
        value={search}
        onChangeText={setSearch}
        placeholder="Search name, role, or company…"
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          {["All", ...CATEGORIES].map((c) => (
            <TouchableOpacity
              key={c}
              onPress={() => setCategory(c)}
              style={[styles.chip, category === c && styles.chipActive]}
            >
              <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      {loading ? (
        <ActivityIndicator size="large" color={COLORS.primary} style={{ marginTop: 32 }} />
      ) : attendees.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No matching attendees yet</Text>
          <Text style={styles.emptySub}>
            Share the event QR code so more people join this event community!
          </Text>
        </View>
      ) : (
        attendees.map((person) => {
          const sent = requestedIds.includes(person.id);
          return (
            <View key={person.id} style={styles.personCard}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {person.name.trim().charAt(0).toUpperCase() || "A"}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name}>{person.name}</Text>
                  {person.isTopRated && (
                    <View style={styles.topBadge}>
                      <Text style={styles.topBadgeText}>⭐ Top Rated</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.role}>
                  {person.designation || person.industry}
                  {person.company ? ` · ${person.company}` : ""}
                </Text>
                <Text style={styles.privacyHint}>
                  🔒 Phone & visiting card unlock after connect
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.connectBtn, sent && styles.connectBtnSent]}
                onPress={() =>
                  setRequestedIds((prev) => (prev.includes(person.id) ? prev : [...prev, person.id]))
                }
              >
                <Text style={[styles.connectText, sent && styles.connectTextSent]}>
                  {sent ? "Sent ✓" : "Connect"}
                </Text>
              </TouchableOpacity>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 18, paddingBottom: 110 },
  h1: { fontSize: 22, fontWeight: "800", color: COLORS.text },
  sub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2, marginBottom: 14 },
  searchInput: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: 12,
  },
  chip: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: 12.5, fontWeight: "700", color: COLORS.text },
  chipTextActive: { color: "#FFF" },
  emptyCard: { backgroundColor: COLORS.card, borderRadius: 20, padding: 24, alignItems: "center" },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  emptySub: { fontSize: 12.5, color: COLORS.textMuted, textAlign: "center", marginTop: 4 },
  personCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 14,
    marginBottom: 10,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 16, fontWeight: "800", color: COLORS.primary },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  name: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  topBadge: { backgroundColor: COLORS.amberSoft, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 99 },
  topBadgeText: { fontSize: 10, fontWeight: "800", color: COLORS.amber },
  role: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2 },
  privacyHint: { fontSize: 11, color: COLORS.primary, marginTop: 3 },
  connectBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
  },
  connectBtnSent: { backgroundColor: COLORS.emeraldSoft },
  connectText: { fontSize: 12, fontWeight: "800", color: "#FFF" },
  connectTextSent: { color: COLORS.emerald },
});
