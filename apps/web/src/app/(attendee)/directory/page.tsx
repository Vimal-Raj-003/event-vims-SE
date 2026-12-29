"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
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
  role?: AttendeeRole;
}

interface RealEventGroup {
  id: string;
  name: string;
  venue: string;
  startAt: string;
  endAt: string;
  bucket: "LIVE" | "UPCOMING" | "PAST";
  isCurrentEvent: boolean;
  memberCount: number;
  connectedCount: number;
}

export default function MyGroupsPage() {
  const [groups, setGroups] = useState<RealEventGroup[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(true);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<"ALL" | "LIVE" | "PAST">("ALL");

  const [members, setMembers] = useState<AttendeeProfile[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [memberSearch, setMemberSearch] = useState("");
  const [selectedIndustry, setSelectedIndustry] = useState("All");
  const [connectionMap, setConnectionMap] = useState<Record<string, "none" | "pending" | "connected">>({});

  useEffect(() => {
    setLoadingGroups(true);
    apiClient
      .get<{
        events?: RealEventGroup[];
        allConnections?: Array<{ attendee?: { id: string } }>;
      }>("/attendees/me/history")
      .then(({ data }) => {
        setGroups(data?.events ?? []);
        const map: Record<string, "none" | "pending" | "connected"> = {};
        for (const c of data?.allConnections ?? []) {
          if (c.attendee?.id) map[c.attendee.id] = "connected";
        }
        setConnectionMap(map);
      })
      .catch(() => setGroups([]))
      .finally(() => setLoadingGroups(false));
  }, []);

  const loadGroupMembers = useCallback(async (targetEventId: string, q = "") => {
    setLoadingMembers(true);
    try {
      const params = new URLSearchParams({ page: "1", pageSize: "80" });
      if (q.trim()) params.set("search", q.trim());
      const { data } = await apiClient.get<{ data?: AttendeeProfile[] }>(
        `/events/${targetEventId}/attendees?${params}`,
      );
      setMembers(data?.data ?? []);
    } catch {
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedGroupId) return;
    const t = setTimeout(() => loadGroupMembers(selectedGroupId, memberSearch), 250);
    return () => clearTimeout(t);
  }, [selectedGroupId, memberSearch, loadGroupMembers]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  );

  const filteredGroups = useMemo(() => {
    return groups.filter((g) => {
      if (groupFilter === "LIVE") return g.bucket === "LIVE" || g.isCurrentEvent;
      if (groupFilter === "PAST") return g.bucket === "PAST";
      return true;
    });
  }, [groups, groupFilter]);

  const industries = useMemo(() => {
    const set = new Set(members.map((m) => m.industry).filter(Boolean));
    return ["All", ...Array.from(set)];
  }, [members]);

  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (selectedIndustry !== "All" && m.industry !== selectedIndustry) return false;
      return true;
    });
  }, [members, selectedIndustry]);

  async function handleConnect(member: AttendeeProfile) {
    if (!selectedGroupId || !selectedGroup?.isCurrentEvent) return;
    if (connectionMap[member.id]) return;
    setConnectionMap((prev) => ({ ...prev, [member.id]: "pending" }));
    try {
      const { data } = await apiClient.post<{
        status?: string;
        mutualAccepted?: boolean;
        alreadyConnected?: boolean;
        alreadyPending?: boolean;
      }>(`/events/${selectedGroupId}/connections`, {
        receiverId: member.id,
      });

      if (data?.status === "ACCEPTED" || data?.mutualAccepted || data?.alreadyConnected) {
        setConnectionMap((prev) => ({ ...prev, [member.id]: "connected" }));
        showToast(`Connected with ${member.firstName}!`);
      } else {
        showToast(
          data?.alreadyPending
            ? `Request already sent to ${member.firstName}`
            : `Connection request sent to ${member.firstName}`,
        );
      }
    } catch (err: unknown) {
      setConnectionMap((prev) => {
        const next = { ...prev };
        delete next[member.id];
        return next;
      });
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      showToast(msg || "Could not send request");
    }
  }

  // ── GROUP DETAIL VIEW ──
  if (selectedGroup) {
    const dateLabel = new Date(selectedGroup.startAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => {
            setSelectedGroupId(null);
            setMemberSearch("");
            setSelectedIndustry("All");
          }}
          className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-bold text-[#0E1F3D] dark:text-[#E6DEC8] hover:bg-[#EFE9DC] dark:hover:bg-white/10"
        >
          ← Back to Groups
        </button>

        <div className="rounded-3xl vims-hero border border-[#E6DEC8]/20 p-5 text-white shadow-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E6DEC8]">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  selectedGroup.bucket === "LIVE" ? "bg-emerald-400 animate-pulse" : "bg-[#D4B483]"
                }`}
              />
              {selectedGroup.bucket === "LIVE" ? "Live Event Group" : "Past Event Group"}
            </span>
            <span className="text-[11px] text-slate-300">{dateLabel}</span>
          </div>

          <h1 className="text-lg font-extrabold leading-snug">{selectedGroup.name}</h1>
          <p className="text-xs text-slate-300 truncate">{selectedGroup.venue}</p>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-2xl bg-white/10 px-3.5 py-2">
              <p className="text-lg font-extrabold text-[#E6DEC8] tabular-nums">{selectedGroup.memberCount}</p>
              <p className="text-[10px] text-slate-300 uppercase">Members</p>
            </div>
            <div className="rounded-2xl bg-white/10 px-3.5 py-2">
              <p className="text-lg font-extrabold text-[#5EEAD4] tabular-nums">{selectedGroup.connectedCount}</p>
              <p className="text-[10px] text-slate-300 uppercase">Connected</p>
            </div>
          </div>
        </div>

        <input
          value={memberSearch}
          onChange={(e) => setMemberSearch(e.target.value)}
          placeholder="Search members by name or company…"
          className="w-full rounded-2xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] px-4 py-2.5 text-sm text-foreground focus:border-[#0E1F3D] focus:outline-none"
        />

        {industries.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {industries.map((ind) => (
              <button
                key={ind}
                type="button"
                onClick={() => setSelectedIndustry(ind)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                  selectedIndustry === ind
                    ? "bg-[#0E1F3D] text-[#E6DEC8]"
                    : "bg-[#EFE9DC] dark:bg-white/10 text-foreground"
                }`}
              >
                {ind}
              </button>
            ))}
          </div>
        )}

        {loadingMembers ? (
          <div className="py-10 text-center text-xs text-muted-foreground">Loading members…</div>
        ) : filteredMembers.length === 0 ? (
          <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center text-xs text-muted-foreground">
            No matching members
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredMembers.map((m) => {
              const status = connectionMap[m.id] ?? "none";
              return (
                <div
                  key={m.id}
                  className="flex items-center gap-3 rounded-2xl ios-glass p-3.5"
                >
                  <AvatarWithStar role={m.role}>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#0E1F3D] text-xs font-bold text-[#E6DEC8]">
                      {m.firstName?.[0] ?? ""}
                      {m.lastName?.[0] ?? ""}
                    </div>
                  </AvatarWithStar>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-foreground truncate">
                        {m.firstName} {m.lastName}
                      </p>
                      <RoleChip role={m.role} />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.designation} · {m.company}
                    </p>
                    {m.industry && (
                      <span className="mt-1 inline-block rounded-full bg-[#0D9488]/10 px-2 py-0.5 text-[10px] font-bold text-[#0D9488]">
                        {m.industry}
                      </span>
                    )}
                  </div>
                  {status === "connected" ? (
                    <span className="shrink-0 rounded-xl bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      Connected
                    </span>
                  ) : status === "pending" ? (
                    <span className="shrink-0 rounded-xl bg-[#EFE9DC] dark:bg-white/10 px-2.5 py-1.5 text-[11px] font-bold text-[#9A6B3F] dark:text-[#D4B483]">
                      Requested
                    </span>
                  ) : selectedGroup.isCurrentEvent ? (
                    <button
                      type="button"
                      onClick={() => handleConnect(m)}
                      className="shrink-0 rounded-xl bg-[#0E1F3D] px-3 py-1.5 text-xs font-bold text-[#F7F4EE]"
                    >
                      Connect
                    </button>
                  ) : (
                    <Link
                      href="/connections"
                      className="shrink-0 rounded-xl border border-[#DFD7C4] dark:border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground"
                    >
                      Past
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ── GROUPS LIST VIEW (100% REAL DB EVENTS) ──
  const hasPast = groups.some((g) => g.bucket === "PAST");

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-foreground">My Groups</h1>
          <p className="text-xs text-muted-foreground">
            {groups.length} event{groups.length === 1 ? "" : "s"} attended
          </p>
        </div>
      </div>

      {hasPast && (
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-[#EFE9DC] dark:bg-white/10 p-1">
          {(["ALL", "LIVE", "PAST"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setGroupFilter(tab)}
              className={`rounded-xl py-1.5 text-xs font-bold transition-all ${
                groupFilter === tab
                  ? "bg-[#0E1F3D] text-[#F7F4EE] shadow-sm"
                  : "text-[#0E1F3D]/70 dark:text-slate-300"
              }`}
            >
              {tab === "ALL" ? "All" : tab === "LIVE" ? "Live" : "Previous"}
            </button>
          ))}
        </div>
      )}

      {loadingGroups ? (
        <div className="py-12 text-center text-xs text-muted-foreground">Loading groups…</div>
      ) : filteredGroups.length === 0 ? (
        <div className="rounded-3xl border border-[#DFD7C4] dark:border-white/10 bg-white dark:bg-[#0D1829] p-8 text-center text-xs text-muted-foreground">
          No event groups yet
        </div>
      ) : (
        <div className="space-y-3">
          {filteredGroups.map((g) => {
            const dateLabel = new Date(g.startAt).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "short",
              year: "numeric",
            });
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => setSelectedGroupId(g.id)}
                className="w-full rounded-3xl ios-glass p-4 text-left hover:border-[#0E1F3D]/40 transition-all space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider ${
                      g.bucket === "LIVE"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-[#EFE9DC] dark:bg-white/10 text-[#9A6B3F] dark:text-[#D4B483]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        g.bucket === "LIVE" ? "bg-emerald-500 animate-pulse" : "bg-[#9A6B3F]"
                      }`}
                    />
                    {g.bucket === "LIVE" ? "Live Event" : "Previous Event"}
                  </span>
                  <span className="text-[11px] font-semibold text-muted-foreground">{dateLabel}</span>
                </div>

                <div>
                  <h2 className="text-base font-extrabold text-foreground leading-snug">{g.name}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground truncate">{g.venue}</p>
                </div>

                <div className="flex items-center justify-between pt-1 text-xs font-bold">
                  <span className="text-muted-foreground">{g.memberCount} members</span>
                  <span className="text-[#0D9488]">{g.connectedCount} connected →</span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
