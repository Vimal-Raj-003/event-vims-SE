"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { useAuthStore } from "@/lib/stores/auth-store";
import { apiClient } from "@/lib/api-client";
import { AvatarWithStar, RoleChip } from "@/components/profile/RoleBadge";
import { showToast } from "@/hooks/use-toast";
import type { AttendeeRole } from "@/lib/role-utils";

interface AttendeeProfile {
  id: string;
  firstName: string;
  lastName: string;
  designation: string;
  company: string;
  industry: string;
  city: string;
  profilePhotoUrl?: string;
  tags?: string[];
  role?: AttendeeRole;
  connectionStatus?: "none" | "pending" | "connected";
}

interface AgendaSession {
  id: string;
  time: string;
  duration: string;
  title: string;
  speaker: string;
  speakerRole: string;
  stage: string;
  track: string;
  live?: boolean;
}

interface EventGroup {
  id: string;
  name: string;
  dateLabel: string;
  venue: string;
  status: "LIVE" | "ATTENDED";
  memberCount: number;
  connectedCount: number;
  category: string;
  previewInitials: string[];
  members: AttendeeProfile[];
  agenda: AgendaSession[];
}

const SAMPLE_GROUPS: EventGroup[] = [
  {
    id: "demo-event-2026",
    name: "TechSummit Bengaluru 2026",
    dateLabel: "24 Dec 2026",
    venue: "Sheraton Grand, Brigade Gateway, Bengaluru",
    status: "LIVE",
    memberCount: 612,
    connectedCount: 14,
    category: "Technology & SaaS",
    previewInitials: ["AM", "PN", "RK", "SV"],
    members: [
      {
        id: "m-1",
        firstName: "Arjun",
        lastName: "Mehta",
        designation: "VP of Engineering",
        company: "CloudScale India",
        industry: "Software",
        city: "Bengaluru",
        role: "KEY_SPEAKER",
        connectionStatus: "none",
      },
      {
        id: "m-2",
        firstName: "Priya",
        lastName: "Nair",
        designation: "Co-Founder & CEO",
        company: "FinBridge Labs",
        industry: "FinTech",
        city: "Bengaluru",
        role: "KEY_ORGANIZER",
        connectionStatus: "connected",
      },
      {
        id: "m-3",
        firstName: "Rohan",
        lastName: "Kulkarni",
        designation: "Head of Product Design",
        company: "Kala Systems",
        industry: "Design",
        city: "Pune",
        connectionStatus: "none",
      },
      {
        id: "m-4",
        firstName: "Sneha",
        lastName: "Venkatesh",
        designation: "Enterprise Partnerships",
        company: "Nexa Manufacturing",
        industry: "Manufacturing",
        city: "Chennai",
        role: "SPONSOR",
        connectionStatus: "pending",
      },
      {
        id: "m-5",
        firstName: "Vikram",
        lastName: "Desai",
        designation: "Principal Investor",
        company: "Meridian Ventures",
        industry: "Venture Capital",
        city: "Mumbai",
        role: "KEY_ORGANIZER",
        connectionStatus: "none",
      },
    ],
    agenda: [
      {
        id: "ag-1",
        time: "09:30 AM",
        duration: "45 min",
        title: "Opening Keynote: Scaling Enterprise AI & Product Teams",
        speaker: "Arjun Mehta",
        speakerRole: "VP of Engineering, CloudScale India",
        stage: "Main Hall A",
        track: "Keynote",
        live: true,
      },
      {
        id: "ag-2",
        time: "10:45 AM",
        duration: "40 min",
        title: "Fireside Chat: Building High-Trust FinTech Ecosystems",
        speaker: "Priya Nair",
        speakerRole: "Co-Founder & CEO, FinBridge Labs",
        stage: "Main Hall A",
        track: "FinTech",
      },
      {
        id: "ag-3",
        time: "12:00 PM",
        duration: "60 min",
        title: "Curated Networking Lunch & Visiting Card Exchange",
        speaker: "All Attendees & Exhibitors",
        speakerRole: "Open Networking Mixer",
        stage: "Courtyard Terrace",
        track: "Networking",
      },
      {
        id: "ag-4",
        time: "02:15 PM",
        duration: "45 min",
        title: "Design Systems That Move at Startup Speed",
        speaker: "Rohan Kulkarni",
        speakerRole: "Head of Product Design, Kala Systems",
        stage: "Studio B",
        track: "Design",
      },
    ],
  },
  {
    id: "demo-chennai-mixer",
    name: "Founders & Design Mixer Chennai",
    dateLabel: "12 Nov 2026",
    venue: "ITC Grand Chola, Guindy, Chennai",
    status: "ATTENDED",
    memberCount: 185,
    connectedCount: 9,
    category: "Design & Leadership",
    previewInitials: ["KR", "AN", "MS"],
    members: [
      {
        id: "m-6",
        firstName: "Karthik",
        lastName: "Rajan",
        designation: "Design Director",
        company: "Studio Madras",
        industry: "Design",
        city: "Chennai",
        role: "KEY_SPEAKER",
        connectionStatus: "connected",
      },
      {
        id: "m-7",
        firstName: "Ananya",
        lastName: "Narayanan",
        designation: "Founder",
        company: "CraftFlow AI",
        industry: "Software",
        city: "Chennai",
        connectionStatus: "none",
      },
      {
        id: "m-8",
        firstName: "Manoj",
        lastName: "Subramanian",
        designation: "Operations Head",
        company: "Delta Precision",
        industry: "Manufacturing",
        city: "Coimbatore",
        connectionStatus: "none",
      },
    ],
    agenda: [
      {
        id: "ag-5",
        time: "05:30 PM",
        duration: "30 min",
        title: "Welcome & Design Craft Showcase",
        speaker: "Karthik Rajan",
        speakerRole: "Design Director, Studio Madras",
        stage: "Chola Ballroom",
        track: "Design",
      },
      {
        id: "ag-6",
        time: "06:15 PM",
        duration: "45 min",
        title: "Founder Stories: From 0 to 100 Enterprise Customers",
        speaker: "Ananya Narayanan",
        speakerRole: "Founder, CraftFlow AI",
        stage: "Chola Ballroom",
        track: "Founders",
      },
    ],
  },
  {
    id: "demo-saas-conclave",
    name: "India B2B SaaS & AI Conclave",
    dateLabel: "04 Oct 2026",
    venue: "Jio World Convention Centre, Mumbai",
    status: "ATTENDED",
    memberCount: 940,
    connectedCount: 21,
    category: "Enterprise & AI",
    previewInitials: ["DM", "RS", "NK", "TP"],
    members: [
      {
        id: "m-9",
        firstName: "Divya",
        lastName: "Menon",
        designation: "Chief Revenue Officer",
        company: "PulseGrid Cloud",
        industry: "Software",
        city: "Mumbai",
        role: "KEY_SPEAKER",
        connectionStatus: "none",
      },
      {
        id: "m-10",
        firstName: "Rahul",
        lastName: "Sharma",
        designation: "Managing Partner",
        company: "Horizon Growth Fund",
        industry: "Venture Capital",
        city: "Delhi NCR",
        role: "KEY_ORGANIZER",
        connectionStatus: "connected",
      },
      {
        id: "m-11",
        firstName: "Neha",
        lastName: "Kapoor",
        designation: "VP Product",
        company: "VeriTrust FinTech",
        industry: "FinTech",
        city: "Bengaluru",
        connectionStatus: "none",
      },
    ],
    agenda: [
      {
        id: "ag-7",
        time: "10:00 AM",
        duration: "50 min",
        title: "Playbook for $10M+ Global SaaS Revenue from India",
        speaker: "Divya Menon",
        speakerRole: "Chief Revenue Officer, PulseGrid Cloud",
        stage: "Pavilion 1",
        track: "GTM & Sales",
      },
      {
        id: "ag-8",
        time: "11:30 AM",
        duration: "45 min",
        title: "What Growth-Stage VCs Look For in 2026",
        speaker: "Rahul Sharma",
        speakerRole: "Managing Partner, Horizon Growth Fund",
        stage: "Pavilion 1",
        track: "Venture",
      },
    ],
  },
];

function isDemoSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = localStorage.getItem("vims:tokens");
    return !!raw && raw.includes("demo-access-token");
  } catch {
    return false;
  }
}

export default function MyGroupsPage() {
  const user = useAuthStore((s) => s.user) as { eventId?: string } | null;
  const activeEventId = useAuthStore((s) => s.activeEventId);
  const eventId = activeEventId || user?.eventId;

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupTab, setGroupTab] = useState<"members" | "agenda">("members");
  const [remindedIds, setRemindedIds] = useState<Record<string, boolean>>({});
  const [groupFilter, setGroupFilter] = useState<"ALL" | "LIVE" | "ATTENDED">("ALL");
  const [groupSearch, setGroupSearch] = useState("");

  // Selected group member states
  const [apiMembers, setApiMembers] = useState<AttendeeProfile[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState<string>("All");
  const [connectionMap, setConnectionMap] = useState<Record<string, "none" | "pending" | "connected">>({});

  const demo = isDemoSession();

  // Build groups list — always show current live event + other attended event groups
  const groups: EventGroup[] = useMemo(() => {
    if (demo) return SAMPLE_GROUPS;
    const pastExamples = SAMPLE_GROUPS.filter((g) => g.status === "ATTENDED");
    if (eventId) {
      return [
        {
          id: eventId,
          name: "VIMS TechSummit 2026 (Live)",
          dateLabel: "Live Now",
          venue: "Chennai Trade Centre, Chennai",
          status: "LIVE",
          memberCount: apiMembers.length,
          connectedCount: Object.values(connectionMap).filter((v) => v === "connected").length,
          category: "Technology & SaaS",
          previewInitials: apiMembers
            .slice(0, 4)
            .map((m) => `${m.firstName?.[0] ?? ""}${m.lastName?.[0] ?? ""}`.toUpperCase()),
          members: apiMembers,
          agenda: SAMPLE_GROUPS[0]!.agenda,
        },
        ...pastExamples,
      ];
    }
    return SAMPLE_GROUPS;
  }, [demo, eventId, apiMembers, connectionMap]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  );

  // Fetch live attendees when a real (non-demo) event group is opened
  const loadApiMembers = useCallback(
    async (targetEventId: string, q = "") => {
      if (demo || !targetEventId) return;
      setLoadingMembers(true);
      try {
        const params = new URLSearchParams({ page: "1", pageSize: "50" });
        if (q) params.set("search", q);
        const { data } = await apiClient.get<{ data: AttendeeProfile[] }>(
          `/events/${targetEventId}/attendees?${params}`,
        );
        setApiMembers(data.data ?? []);
      } catch {
        setApiMembers([]);
      } finally {
        setLoadingMembers(false);
      }
    },
    [demo],
  );

  useEffect(() => {
    if (!demo && eventId && !selectedGroupId) {
      loadApiMembers(eventId, "");
    }
  }, [demo, eventId, selectedGroupId, loadApiMembers]);

  // Hydrate real connected status for members in the active event group
  useEffect(() => {
    if (demo || !eventId) return;
    apiClient
      .get<Array<{ attendee?: { id: string } }>>(`/events/${eventId}/connections`)
      .then(({ data }) => {
        if (!Array.isArray(data)) return;
        setConnectionMap((prev) => {
          const next = { ...prev };
          for (const c of data) {
            if (c.attendee?.id) next[c.attendee.id] = "connected";
          }
          return next;
        });
      })
      .catch(() => {});
  }, [demo, eventId]);

  useEffect(() => {
    if (!demo && selectedGroupId) {
      const t = setTimeout(() => loadApiMembers(selectedGroupId, memberSearch), 300);
      return () => clearTimeout(t);
    }
  }, [demo, selectedGroupId, memberSearch, loadApiMembers]);

  const filteredGroups = useMemo(() => {
    return groups.filter((g) => {
      if (groupFilter !== "ALL" && g.status !== groupFilter) return false;
      if (groupSearch.trim()) {
        const q = groupSearch.toLowerCase();
        return (
          g.name.toLowerCase().includes(q) ||
          g.venue.toLowerCase().includes(q) ||
          g.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [groups, groupFilter, groupSearch]);

  const groupMembers = useMemo(() => {
    if (!selectedGroup) return [];
    const base = demo ? selectedGroup.members : apiMembers;
    return base.filter((m) => {
      if (selectedIndustry !== "All" && m.industry !== selectedIndustry) return false;
      if (memberSearch.trim()) {
        const q = memberSearch.toLowerCase();
        return (
          `${m.firstName} ${m.lastName}`.toLowerCase().includes(q) ||
          m.company.toLowerCase().includes(q) ||
          m.designation.toLowerCase().includes(q) ||
          m.city.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectedGroup, demo, apiMembers, selectedIndustry, memberSearch]);

  const industries = useMemo(() => {
    if (!selectedGroup) return ["All"];
    const base = demo ? selectedGroup.members : apiMembers;
    const set = new Set<string>(base.map((m) => m.industry).filter(Boolean));
    return ["All", ...Array.from(set)];
  }, [selectedGroup, demo, apiMembers]);

  function getMemberStatus(m: AttendeeProfile): "none" | "pending" | "connected" {
    return connectionMap[m.id] ?? m.connectionStatus ?? "none";
  }

  async function handleConnect(member: AttendeeProfile) {
    const current = getMemberStatus(member);
    if (current !== "none") return;

    setConnectionMap((prev) => ({ ...prev, [member.id]: "pending" }));
    showToast(`Connection request sent to ${member.firstName} ${member.lastName}`);

    if (!demo && selectedGroupId) {
      try {
        await apiClient.post(`/events/${selectedGroupId}/connections`, {
          receiverId: member.id,
        });
      } catch {
        // Keep optimistic UI in preview
      }
    }
  }

  function getInitials(a: AttendeeProfile) {
    return `${a.firstName?.[0] ?? ""}${a.lastName?.[0] ?? ""}`.toUpperCase();
  }

  // ── VIEW 2: SELECTED GROUP MEMBERS LIST ──────────────────────────────────
  if (selectedGroup) {
    return (
      <div className="space-y-4">
        {/* Back button */}
        <button
          type="button"
          onClick={() => {
            setSelectedGroupId(null);
            setGroupTab("members");
            setMemberSearch("");
            setSelectedIndustry("All");
          }}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#EFE9DC] dark:hover:bg-white/10 transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
          </svg>
          Back to My Groups
        </button>

        {/* Group Hero Header */}
        <div className="rounded-3xl vims-navy-card border border-[#E6DEC8]/25 p-5 text-white shadow-lg shadow-[#0A1628]/15">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-[#E6DEC8]/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  selectedGroup.status === "LIVE" ? "bg-emerald-400 animate-pulse" : "bg-[#E6DEC8]"
                }`}
              />
              {selectedGroup.status === "LIVE" ? "Live Event Group" : "Attended Group"}
            </span>
            <span className="text-[11px] font-semibold text-[#E6DEC8]/80">
              {selectedGroup.dateLabel}
            </span>
          </div>

          <h1 className="mt-3 text-lg font-extrabold leading-snug text-white">
            {selectedGroup.name}
          </h1>
          <p className="mt-1 text-xs text-slate-300 flex items-center gap-1.5">
            <svg className="h-3.5 w-3.5 text-[#E6DEC8] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
            </svg>
            <span className="truncate">{selectedGroup.venue}</span>
          </p>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-white/[0.08] border border-[#E6DEC8]/15 px-3.5 py-2.5">
              <p className="text-lg font-extrabold text-[#E6DEC8] tabular-nums leading-none">
                {selectedGroup.memberCount}
              </p>
              <p className="text-[10px] text-slate-300 uppercase tracking-wider mt-1">
                Group Members
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.08] border border-[#E6DEC8]/15 px-3.5 py-2.5">
              <p className="text-lg font-extrabold text-[#E6DEC8] tabular-nums leading-none">
                {selectedGroup.connectedCount}
              </p>
              <p className="text-[10px] text-slate-300 uppercase tracking-wider mt-1">
                Connected
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.08] border border-[#E6DEC8]/15 px-3.5 py-2.5">
              <p className="text-lg font-extrabold text-[#5EEAD4] tabular-nums leading-none">
                {selectedGroup.agenda.length}
              </p>
              <p className="text-[10px] text-slate-300 uppercase tracking-wider mt-1">
                Sessions
              </p>
            </div>
          </div>
        </div>

        {/* Oval Pill Switcher: Members vs Event Schedule / Agenda */}
        <div className="inline-flex w-full sm:w-auto rounded-full border border-[#DFD7C4] dark:border-white/15 bg-[#EFE9DC] dark:bg-white/5 p-1">
          <button
            type="button"
            onClick={() => setGroupTab("members")}
            className={`flex-1 sm:flex-none rounded-full px-5 py-2 text-xs font-extrabold transition-all ${
              groupTab === "members"
                ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628] shadow-sm"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            Members ({groupMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setGroupTab("agenda")}
            className={`flex-1 sm:flex-none rounded-full px-5 py-2 text-xs font-extrabold transition-all ${
              groupTab === "agenda"
                ? "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628] shadow-sm"
                : "text-[#0E1F3D]/70 dark:text-slate-300"
            }`}
          >
            Event Schedule ({selectedGroup.agenda.length})
          </button>
        </div>

        {groupTab === "agenda" ? (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F] dark:text-[#D4B483]">
                Today&apos;s Event Timeline
              </p>
              <p className="text-[11px] text-[#0E1F3D]/60 dark:text-slate-400">
                Tap Remind Me for session alerts
              </p>
            </div>

            <div className="relative space-y-3.5 pl-4 before:absolute before:left-[7px] before:top-3 before:bottom-3 before:w-[2px] before:bg-[#DFD7C4] dark:before:bg-white/15">
              {selectedGroup.agenda.map((session, idx) => {
                const reminded = !!remindedIds[session.id];
                return (
                  <motion.div
                    key={session.id}
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 }}
                    whileHover={{ y: -3, scale: 1.008 }}
                    className="relative rounded-2xl ios-glass p-4 sm:p-5 border border-[#E6DEC8] dark:border-white/10"
                  >
                    {/* Timeline dot */}
                    <span
                      className={`absolute -left-[14px] top-6 h-3 w-3 rounded-full border-2 border-[#F7F4EE] dark:border-[#0A1628] ${
                        session.live ? "bg-[#0D9488] animate-pulse" : "bg-[#9A6B3F] dark:bg-[#D4B483]"
                      }`}
                    />
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-[#0E1F3D] dark:bg-[#E6DEC8] px-2.5 py-0.5 text-[10px] font-extrabold text-[#E6DEC8] dark:text-[#0A1628]">
                            {session.time}
                          </span>
                          <span className="text-[11px] font-semibold text-[#0E1F3D]/60 dark:text-slate-400">
                            {session.duration} · {session.stage}
                          </span>
                          <span className="rounded-full bg-[#EFE9DC] dark:bg-white/10 px-2 py-0.5 text-[10px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                            {session.track}
                          </span>
                          {session.live && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#0D9488]/15 px-2.5 py-0.5 text-[10px] font-extrabold text-[#0D9488] dark:text-[#5EEAD4]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#0D9488] dark:bg-[#5EEAD4] animate-pulse" />
                              Happening Now
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm sm:text-base font-extrabold text-[#0A1628] dark:text-[#F5F0E6]">
                          {session.title}
                        </h3>
                        <p className="text-xs text-[#0E1F3D]/70 dark:text-slate-300">
                          <strong className="font-bold text-[#0A1628] dark:text-white">{session.speaker}</strong> · {session.speakerRole}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setRemindedIds((prev) => ({ ...prev, [session.id]: !reminded }));
                          showToast(
                            reminded
                              ? `Removed reminder for "${session.title}"`
                              : `Reminder set for ${session.time} · ${session.stage}`,
                          );
                        }}
                        className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-all ${
                          reminded
                            ? "bg-[#0F766E]/15 border border-[#0F766E]/30 text-[#0F766E] dark:text-[#5EEAD4]"
                            : "bg-[#0E1F3D] dark:bg-[#E6DEC8] text-[#E6DEC8] dark:text-[#0A1628]"
                        }`}
                      >
                        {reminded ? "Reminder Set ✓" : "Remind Me"}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </div>
        ) : (
          <>

        {/* Search Members */}
        <div className="relative">
          <svg
            className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0E1F3D]/45"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 10.607z" />
          </svg>
          <input
            value={memberSearch}
            onChange={(e) => setMemberSearch(e.target.value)}
            placeholder="Search members by name, company, role…"
            className="w-full rounded-2xl border border-[#DFD7C4] bg-white pl-10 pr-4 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/40 focus:border-[#0E1F3D] focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
          />
        </div>

        {/* Industry Filter Pills */}
        {industries.length > 1 && (
          <div className="flex gap-2 overflow-x-auto scrollbar-none pb-1">
            {industries.map((ind) => {
              const active = selectedIndustry === ind;
              return (
                <button
                  key={ind}
                  type="button"
                  onClick={() => setSelectedIndustry(ind)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    active
                      ? "bg-[#0E1F3D] text-[#E6DEC8]"
                      : "bg-white border border-[#DFD7C4] text-[#0E1F3D]/75 hover:bg-[#EFE9DC]"
                  }`}
                >
                  {ind}
                </button>
              );
            })}
          </div>
        )}

        {/* Members List */}
        <div className="flex items-center justify-between pt-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#9A6B3F]">
            Members ({groupMembers.length})
          </p>
          <p className="text-[11px] text-[#0E1F3D]/55">
            Contact unlocks on mutual accept
          </p>
        </div>

        {loadingMembers ? (
          <div className="flex h-40 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0E1F3D] border-t-transparent" />
          </div>
        ) : groupMembers.length === 0 ? (
          <div className="rounded-3xl border border-[#E6DEC8] bg-white p-8 text-center">
            <p className="text-sm font-bold text-[#0A1628]">No matching members</p>
            <p className="mt-1 text-xs text-[#0E1F3D]/60">
              Try a different search keyword or industry filter.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {groupMembers.map((m) => {
              const status = getMemberStatus(m);
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-[#E6DEC8] bg-white p-4 shadow-sm hover:border-[#C8B99B] transition-all"
                >
                  <div className="flex items-start gap-3">
                    <Link href={`/profile/${m.id}?from=directory`} className="shrink-0">
                      <AvatarWithStar role={m.role}>
                        {m.profilePhotoUrl ? (
                          <img
                            src={m.profilePhotoUrl}
                            alt={m.firstName}
                            className="h-12 w-12 rounded-2xl object-cover shrink-0"
                          />
                        ) : (
                          <div className="h-12 w-12 rounded-2xl bg-[#0E1F3D] text-[#E6DEC8] flex items-center justify-center text-sm font-extrabold shrink-0">
                            {getInitials(m)}
                          </div>
                        )}
                      </AvatarWithStar>
                    </Link>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Link
                          href={`/profile/${m.id}?from=directory`}
                          className="text-sm font-extrabold text-[#0A1628] hover:text-[#1B3B7A] truncate"
                        >
                          {m.firstName} {m.lastName}
                        </Link>
                        <RoleChip role={m.role} />
                      </div>
                      <p className="text-xs font-medium text-[#0E1F3D]/75 truncate mt-0.5">
                        {m.designation} · {m.company}
                      </p>
                      <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                        <span className="rounded-md bg-[#F7F4EE] border border-[#E6DEC8] px-2 py-0.5 text-[10px] font-bold text-[#9A6B3F]">
                          {m.industry}
                        </span>
                        <span className="rounded-md bg-[#F7F4EE] px-2 py-0.5 text-[10px] font-medium text-[#0E1F3D]/65">
                          {m.city}
                        </span>
                      </div>
                    </div>

                    {/* Connect Button */}
                    <div className="shrink-0">
                      {status === "connected" ? (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-[#0F766E]/10 border border-[#0F766E]/25 px-3 py-2 text-xs font-bold text-[#0F766E]">
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          Connected
                        </span>
                      ) : status === "pending" ? (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-[#EFE9DC] border border-[#DFD7C4] px-3 py-2 text-xs font-bold text-[#9A6B3F]">
                          Requested
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleConnect(m)}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#0E1F3D] px-3.5 py-2 text-xs font-bold text-[#F7F4EE] hover:bg-[#1B3B7A] active:scale-[0.98] transition-all shadow-sm"
                        >
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                          </svg>
                          Connect
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </div>
    );
  }

  // ── VIEW 1: MY GROUPS (ALL ATTENDED EVENTS LIST) ─────────────────────────
  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-[#0A1628]">My Groups</h1>
          <p className="mt-0.5 text-xs text-[#0E1F3D]/65">
            Events you&apos;ve joined — tap any group to browse &amp; connect with members
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#0E1F3D] px-3 py-1 text-[11px] font-bold text-[#E6DEC8]">
          {groups.length} {groups.length === 1 ? "Event" : "Events"}
        </span>
      </div>

      {/* Search Groups */}
      <div className="relative">
        <svg
          className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#0E1F3D]/45"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 15.803a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          value={groupSearch}
          onChange={(e) => setGroupSearch(e.target.value)}
          placeholder="Search your event groups…"
          className="w-full rounded-2xl border border-[#DFD7C4] bg-white pl-10 pr-4 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/40 focus:border-[#0E1F3D] focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10"
        />
      </div>

      {/* Filter Tabs */}
      <div className="inline-flex rounded-2xl border border-[#DFD7C4] bg-[#EFE9DC] p-1 w-full">
        {(
          [
            { key: "ALL", label: "All Events" },
            { key: "LIVE", label: "Live Now" },
            { key: "ATTENDED", label: "Past Events" },
          ] as const
        ).map((tab) => {
          const active = groupFilter === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setGroupFilter(tab.key)}
              className={`flex-1 rounded-xl py-2 text-xs font-bold transition-all ${
                active
                  ? "bg-[#0E1F3D] text-[#E6DEC8] shadow-sm"
                  : "text-[#0E1F3D]/70 hover:text-[#0A1628]"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Event Group Cards */}
      {filteredGroups.length === 0 ? (
        <div className="rounded-3xl border border-[#E6DEC8] bg-white p-8 text-center">
          <p className="text-sm font-bold text-[#0A1628]">No event groups found</p>
          <p className="mt-1 text-xs text-[#0E1F3D]/60">
            Scan an event QR code to join a new community.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredGroups.map((group, idx) => {
            const isLive = group.status === "LIVE";
            return (
              <motion.button
                key={group.id}
                type="button"
                initial={{ opacity: 0, y: 22, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: false, amount: 0.2 }}
                transition={{ type: "spring", stiffness: 260, damping: 24, delay: idx * 0.04 }}
                whileHover={{ y: -3, scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                onClick={() => setSelectedGroupId(group.id)}
                className="group w-full text-left rounded-3xl ios-glass p-5 hover:shadow-lg transition-shadow"
              >
                {/* Top row: status + date */}
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isLive
                        ? "bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20"
                        : "bg-[#EFE9DC] text-[#9A6B3F] border border-[#DFD7C4]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        isLive ? "bg-[#0F766E] animate-pulse" : "bg-[#9A6B3F]"
                      }`}
                    />
                    {isLive ? "Live Now" : "Attended"}
                  </span>
                  <span className="text-[11px] font-semibold text-[#0E1F3D]/55">
                    {group.dateLabel}
                  </span>
                </div>

                {/* Title + Venue */}
                <h2 className="mt-3 text-base font-extrabold text-[#0A1628] group-hover:text-[#1B3B7A] transition-colors leading-snug">
                  {group.name}
                </h2>
                <p className="mt-1 text-xs text-[#0E1F3D]/65 flex items-center gap-1.5">
                  <svg className="h-3.5 w-3.5 text-[#9A6B3F] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />
                  </svg>
                  <span className="truncate">{group.venue}</span>
                </p>

                {/* Divider */}
                <div className="my-3.5 h-px bg-[#EFE9DC]" />

                {/* Bottom row: avatar stack + counts + CTA */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex -space-x-2">
                      {group.previewInitials.slice(0, 4).map((init, i) => (
                        <div
                          key={`${group.id}-${i}`}
                          className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#0E1F3D] text-[10px] font-extrabold text-[#E6DEC8]"
                        >
                          {init}
                        </div>
                      ))}
                    </div>
                    <div className="text-xs text-[#0E1F3D]/70 truncate">
                      <span className="font-extrabold text-[#0A1628] tabular-nums">
                        {group.memberCount}
                      </span>{" "}
                      members ·{" "}
                      <span className="font-bold text-[#0F766E] tabular-nums">
                        {group.connectedCount}
                      </span>{" "}
                      connected
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1 shrink-0 rounded-xl bg-[#F7F4EE] border border-[#E6DEC8] px-3 py-1.5 text-[11px] font-bold text-[#0E1F3D] group-hover:bg-[#0E1F3D] group-hover:text-[#E6DEC8] group-hover:border-[#0E1F3D] transition-colors">
                    Members
                    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" />
                    </svg>
                  </span>
                </div>
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}
