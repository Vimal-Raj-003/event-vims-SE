import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Alert,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { COLORS, CATEGORIES } from "../theme";
import {
  scanVisitingCard,
  fetchPreviewAttendees,
  quickOnboardAttendee,
  saveSession,
  type CardFields,
  type MobileSession,
  type PreviewAttendee,
} from "../services/api";

interface ScanScreenProps {
  defaultEventId: string;
  defaultEventName: string;
  onOnboardComplete: (session: MobileSession) => void;
}

type Step = "choose" | "form" | "connect";

export function ScanScreen({
  defaultEventId,
  defaultEventName,
  onOnboardComplete,
}: ScanScreenProps) {
  const [step, setStep] = useState<Step>("choose");
  const [eventId, setEventId] = useState(defaultEventId);
  const [eventName] = useState(defaultEventName);

  const [scanning, setScanning] = useState(false);
  const [scanMeta, setScanMeta] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [profileMode, setProfileMode] = useState<"Business" | "Personal">("Business");
  const [form, setForm] = useState<CardFields>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    designation: "",
    company: "",
    industry: "Software",
    city: "",
    address: "",
    websiteUrl: "",
  });

  // Step 3: "Who do you want to connect?"
  const [targetCategory, setTargetCategory] = useState("Software");
  const [connectToAll, setConnectToAll] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [previewList, setPreviewList] = useState<PreviewAttendee[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const completeness = useMemo(() => {
    const vals = [
      form.firstName,
      form.lastName,
      form.email,
      form.phone,
      form.designation,
      form.company,
      form.industry,
      form.city,
      form.address || form.websiteUrl,
    ];
    const filled = vals.filter((v) => v.trim().length > 0).length;
    return Math.round((filled / vals.length) * 100);
  }, [form]);

  useEffect(() => {
    if (step !== "connect" || connectToAll || !eventId) return;
    let active = true;
    setLoadingPreview(true);
    fetchPreviewAttendees(eventId, targetCategory, searchQuery)
      .then((list) => {
        if (active) setPreviewList(list);
      })
      .finally(() => {
        if (active) setLoadingPreview(false);
      });
    return () => {
      active = false;
    };
  }, [step, connectToAll, eventId, targetCategory, searchQuery]);

  async function pickAndScan(useCamera: boolean) {
    try {
      const perm = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!perm.granted) {
        Alert.alert("Permission needed", "Please allow camera/gallery access to scan your visiting card.");
        return;
      }

      const picked = useCamera
        ? await ImagePicker.launchCameraAsync({ quality: 0.9, allowsEditing: true, aspect: [16, 10] })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.9, allowsEditing: true, aspect: [16, 10] });

      if (picked.canceled || !picked.assets[0]?.uri) return;

      setScanning(true);
      const res = await scanVisitingCard(picked.assets[0].uri);
      setForm((prev) => ({
        firstName: res.fields.firstName || prev.firstName,
        lastName: res.fields.lastName || prev.lastName,
        email: res.fields.email || prev.email,
        phone: res.fields.phone || prev.phone,
        designation: res.fields.designation || prev.designation,
        company: res.fields.company || prev.company,
        industry: res.fields.industry || prev.industry || "Software",
        city: res.fields.city || prev.city,
        address: res.fields.address || prev.address,
        websiteUrl: res.fields.websiteUrl || prev.websiteUrl,
      }));
      if (res.fields.industry) setTargetCategory(res.fields.industry);
      setScanMeta(
        res.source === "ai_fallback"
          ? `AI Vision Fallback (${res.confidence}%)`
          : `Smart OCR (${res.confidence}% confidence)`,
      );
      setStep("form");
    } catch (e) {
      Alert.alert(
        "OCR Scan Error",
        `${(e as Error).message}. Check API URL in Settings or fill manually.`,
      );
      setStep("form");
    } finally {
      setScanning(false);
    }
  }

  function togglePerson(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function handleFinish() {
    if (!form.firstName.trim() || !form.email.trim()) {
      Alert.alert("Required", "Please enter First Name and Email.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await quickOnboardAttendee({
        eventId,
        email: form.email.trim(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        phone: form.phone.trim(),
        designation: form.designation.trim(),
        company: form.company.trim(),
        industry: form.industry.trim(),
        businessType: profileMode,
        city: form.city.trim(),
        address: form.address.trim(),
        websiteUrl: form.websiteUrl.trim(),
        targetCategory,
        connectToAllCategory: connectToAll,
        selectedAttendeeIds: connectToAll ? [] : selectedIds,
      });

      const session: MobileSession = {
        accessToken: res.accessToken,
        refreshToken: res.refreshToken,
        eventId,
        eventName,
        connectionsSentCount: res.connectionsSentCount,
        user: {
          id: res.user.id,
          name: res.user.name,
          email: res.user.email,
          phone: form.phone,
          designation: form.designation,
          company: form.company,
          industry: form.industry,
          city: form.city,
          completeness,
        },
      };
      await saveSession(session);
      onOnboardComplete(session);
    } catch (e) {
      Alert.alert("Could not join event", (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      {/* Top Event Pill */}
      <View style={styles.eventPill}>
        <View>
          <Text style={styles.eventEyebrow}>EVENT COMMUNITY</Text>
          <Text style={styles.eventTitle}>{eventName}</Text>
        </View>
        <View style={styles.stepBadge}>
          <Text style={styles.stepBadgeText}>
            Step {step === "choose" ? 1 : step === "form" ? 2 : 3} / 3
          </Text>
        </View>
      </View>

      {/* STEP 1: CHOOSE SCAN CARD OR FORM FILL */}
      {step === "choose" && (
        <View style={styles.stack}>
          <Text style={styles.h1}>Join Event</Text>
          <Text style={styles.sub}>
            Scan your visiting card with back camera (Smart OCR auto-fill) or fill the form manually.
          </Text>

          {scanning ? (
            <View style={styles.loaderCard}>
              <ActivityIndicator size="large" color={COLORS.primary} />
              <Text style={styles.loaderTitle}>Analysing visiting card with OCR…</Text>
              <Text style={styles.loaderSub}>
                Extracting name, phone, email, role & company
              </Text>
            </View>
          ) : (
            <>
              <TouchableOpacity
                style={styles.primaryOption}
                onPress={() => pickAndScan(true)}
                activeOpacity={0.85}
              >
                <View style={styles.optIconPrimary}>
                  <Text style={styles.optEmoji}>📸</Text>
                </View>
                <View style={styles.optTextWrap}>
                  <Text style={styles.optTitle}>Scan Visiting Card (Camera)</Text>
                  <Text style={styles.optDesc}>
                    Opens back camera with crop frame + RapidOCR auto-fill
                  </Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.galleryBtn}
                onPress={() => pickAndScan(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.galleryBtnText}>🖼️  Upload Visiting Card from Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.secondaryOption}
                onPress={() => setStep("form")}
                activeOpacity={0.85}
              >
                <View style={styles.optIconNeutral}>
                  <Text style={styles.optEmoji}>✍️</Text>
                </View>
                <View style={styles.optTextWrap}>
                  <Text style={styles.optTitle}>Fill Form Manually</Text>
                  <Text style={styles.optDesc}>
                    Enter your name, email, phone & personal/business card details
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.eventIdBox}>
                <Text style={styles.label}>Event ID (auto-filled from QR)</Text>
                <TextInput
                  value={eventId}
                  onChangeText={setEventId}
                  style={styles.input}
                  placeholder="Paste Event ID"
                />
              </View>
            </>
          )}
        </View>
      )}

      {/* STEP 2: AUTO-FILLED VISITING CARD FORM */}
      {step === "form" && (
        <View style={styles.stack}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.h1}>Your Visiting Card</Text>
              <Text style={styles.sub}>
                {scanMeta ? `${scanMeta} — review & edit` : "Fill all fields for Top Rated badge"}
              </Text>
            </View>
            <TouchableOpacity style={styles.rescanBtn} onPress={() => pickAndScan(true)}>
              <Text style={styles.rescanText}>📸 Rescan</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.scoreBarCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.scoreLabel}>Profile Completeness</Text>
              <Text style={styles.scoreVal}>
                {completeness}% {completeness >= 85 ? "⭐ Top Rated" : ""}
              </Text>
            </View>
            <View style={styles.barBg}>
              <View style={[styles.barFill, { width: `${completeness}%` }]} />
            </View>
          </View>

          <View style={styles.toggleRow}>
            {(["Business", "Personal"] as const).map((m) => (
              <TouchableOpacity
                key={m}
                onPress={() => setProfileMode(m)}
                style={[styles.toggleBtn, profileMode === m && styles.toggleBtnActive]}
              >
                <Text style={[styles.toggleText, profileMode === m && styles.toggleTextActive]}>
                  {m} Details
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>First Name *</Text>
            <TextInput
              style={styles.input}
              value={form.firstName}
              onChangeText={(v) => setForm((p) => ({ ...p, firstName: v }))}
              placeholder="Abilasri"
            />
            <Text style={styles.label}>Last Name</Text>
            <TextInput
              style={styles.input}
              value={form.lastName}
              onChangeText={(v) => setForm((p) => ({ ...p, lastName: v }))}
              placeholder="Optional"
            />
            <Text style={styles.label}>Email *</Text>
            <TextInput
              style={styles.input}
              keyboardType="email-address"
              autoCapitalize="none"
              value={form.email}
              onChangeText={(v) => setForm((p) => ({ ...p, email: v }))}
              placeholder="abilasri43@gmail.com"
            />
            <Text style={styles.label}>Phone Number</Text>
            <TextInput
              style={styles.input}
              keyboardType="phone-pad"
              value={form.phone}
              onChangeText={(v) => setForm((p) => ({ ...p, phone: v }))}
              placeholder="7397075913"
            />
            <Text style={styles.label}>Role / Designation</Text>
            <TextInput
              style={styles.input}
              value={form.designation}
              onChangeText={(v) => setForm((p) => ({ ...p, designation: v }))}
              placeholder="Software Developer"
            />
            <Text style={styles.label}>Company</Text>
            <TextInput
              style={styles.input}
              value={form.company}
              onChangeText={(v) => setForm((p) => ({ ...p, company: v }))}
              placeholder="Vims Enterprise"
            />
            <Text style={styles.label}>City</Text>
            <TextInput
              style={styles.input}
              value={form.city}
              onChangeText={(v) => setForm((p) => ({ ...p, city: v }))}
              placeholder="Chennai"
            />
            <Text style={styles.label}>Address / Website</Text>
            <TextInput
              style={styles.input}
              value={form.address}
              onChangeText={(v) => setForm((p) => ({ ...p, address: v }))}
              placeholder="Chennai, Tamil Nadu - 600042"
            />
          </View>

          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.backBtn} onPress={() => setStep("choose")}>
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.nextBtn} onPress={() => setStep("connect")}>
              <Text style={styles.nextBtnText}>Next: Who to Connect →</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* STEP 3: WHO YOU WANT TO CONNECT + CONNECT TO ALL */}
      {step === "connect" && (
        <View style={styles.stack}>
          <Text style={styles.h1}>Who do you want to connect?</Text>
          <Text style={styles.sub}>
            Pick a category. Phone & full visiting card unlock only after they accept!
          </Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {CATEGORIES.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => setTargetCategory(c)}
                  style={[styles.chip, targetCategory === c && styles.chipActive]}
                >
                  <Text style={[styles.chipText, targetCategory === c && styles.chipTextActive]}>
                    {c}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          {/* Default-checked Connect to all [Category] */}
          <TouchableOpacity
            style={styles.checkCard}
            onPress={() => setConnectToAll((v) => !v)}
            activeOpacity={0.85}
          >
            <View style={[styles.checkbox, connectToAll && styles.checkboxChecked]}>
              {connectToAll && <Text style={styles.checkmark}>✓</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.checkTitle}>Connect to all {targetCategory}</Text>
              <Text style={styles.checkSub}>
                Auto-send requests to everyone in {targetCategory} at this event. Uncheck to search or pick Top Rated.
              </Text>
            </View>
          </TouchableOpacity>

          {!connectToAll && (
            <View style={styles.card}>
              <TextInput
                style={styles.input}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search person by name or company…"
              />
              {loadingPreview ? (
                <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 14 }} />
              ) : previewList.length === 0 ? (
                <Text style={styles.emptyText}>
                  No attendees in {targetCategory} yet — you&apos;ll be first!
                </Text>
              ) : (
                previewList.map((p) => {
                  const picked = selectedIds.includes(p.id);
                  return (
                    <TouchableOpacity
                      key={p.id}
                      onPress={() => togglePerson(p.id)}
                      style={[styles.personRow, picked && styles.personRowActive]}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.personName}>
                          {p.name} {p.isTopRated ? "⭐" : ""}
                        </Text>
                        <Text style={styles.personMeta}>
                          {p.designation || p.industry}
                          {p.company ? ` · ${p.company}` : ""}
                        </Text>
                      </View>
                      <View style={[styles.checkboxSmall, picked && styles.checkboxChecked]}>
                        {picked && <Text style={styles.checkmark}>✓</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </View>
          )}

          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.backBtn} onPress={() => setStep("form")}>
              <Text style={styles.backBtnText}>Back</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.nextBtn, submitting && { opacity: 0.6 }]}
              disabled={submitting}
              onPress={handleFinish}
            >
              <Text style={styles.nextBtnText}>
                {submitting ? "Joining Event…" : "Create Profile & Enter →"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 18, paddingBottom: 120 },
  stack: { gap: 12 },
  eventPill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  eventEyebrow: { fontSize: 10, fontWeight: "800", color: COLORS.primary, letterSpacing: 0.8 },
  eventTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text, marginTop: 2 },
  stepBadge: { backgroundColor: COLORS.emeraldSoft, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  stepBadgeText: { fontSize: 11, fontWeight: "800", color: COLORS.emerald },
  h1: { fontSize: 22, fontWeight: "800", color: COLORS.text },
  sub: { fontSize: 13, color: COLORS.textMuted, lineHeight: 18 },
  loaderCard: {
    backgroundColor: COLORS.card,
    borderRadius: 22,
    padding: 28,
    alignItems: "center",
    gap: 10,
  },
  loaderTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  loaderSub: { fontSize: 12, color: COLORS.textMuted },
  primaryOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: 22,
    padding: 16,
  },
  secondaryOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 22,
    padding: 16,
  },
  optIconPrimary: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  optIconNeutral: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  optEmoji: { fontSize: 22 },
  optTextWrap: { flex: 1 },
  optTitle: { fontSize: 15, fontWeight: "800", color: COLORS.text },
  optDesc: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  galleryBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    borderRadius: 16,
    paddingVertical: 12,
    alignItems: "center",
  },
  galleryBtnText: { fontSize: 13, fontWeight: "700", color: COLORS.primary },
  eventIdBox: { marginTop: 6 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 16,
    gap: 8,
  },
  label: { fontSize: 12, fontWeight: "700", color: COLORS.text, marginTop: 4 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  rescanBtn: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  rescanText: { fontSize: 12, fontWeight: "800", color: COLORS.primary },
  scoreBarCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 12,
    gap: 6,
  },
  scoreLabel: { fontSize: 12, fontWeight: "700", color: COLORS.text },
  scoreVal: { fontSize: 12, fontWeight: "800", color: COLORS.emerald },
  barBg: { height: 7, backgroundColor: COLORS.bg, borderRadius: 99, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: COLORS.emerald, borderRadius: 99 },
  toggleRow: {
    flexDirection: "row",
    backgroundColor: "#E2E8F0",
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  toggleBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center" },
  toggleBtnActive: { backgroundColor: COLORS.card },
  toggleText: { fontSize: 12.5, fontWeight: "700", color: COLORS.textMuted },
  toggleTextActive: { color: COLORS.text },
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
  checkCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 2,
    borderColor: COLORS.primary,
    borderRadius: 20,
    padding: 14,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.primary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  checkboxSmall: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxChecked: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  checkmark: { color: "#FFF", fontSize: 13, fontWeight: "900" },
  checkTitle: { fontSize: 14.5, fontWeight: "800", color: COLORS.text },
  checkSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  emptyText: { textAlign: "center", fontSize: 12.5, color: COLORS.textMuted, paddingVertical: 14 },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 6,
  },
  personRowActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  personName: { fontSize: 14, fontWeight: "800", color: COLORS.text },
  personMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  backBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 20,
    paddingVertical: 15,
    justifyContent: "center",
  },
  backBtnText: { fontSize: 14, fontWeight: "700", color: COLORS.text },
  nextBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  nextBtnText: { fontSize: 14.5, fontWeight: "800", color: "#FFF" },
});
