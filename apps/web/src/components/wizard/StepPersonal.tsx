"use client";

import { useEffect, useRef, useState } from "react";
import { SEX_OPTIONS } from "@vims-events/shared";

interface StepPersonalProps {
  defaultValues?: Record<string, unknown>;
  onNext: (data: Record<string, unknown>) => void;
  isLoading?: boolean;
}

export function StepPersonal({ defaultValues, onNext, isLoading }: StepPersonalProps) {
  const [form, setForm] = useState({
    firstName: (defaultValues?.firstName as string) ?? "",
    lastName: (defaultValues?.lastName as string) ?? "",
    age: (defaultValues?.age as string) ?? "",
    sex: (defaultValues?.sex as string) ?? "",
    email: (defaultValues?.email as string) ?? "",
    phone: (defaultValues?.phone as string) ?? "",
  });
  const [photoUrl, setPhotoUrl] = useState((defaultValues?.profilePhotoUrl as string) ?? "");
  const [uploadError, setUploadError] = useState("");
  const hasUserEdited = useRef(false);

  useEffect(() => {
    if (!defaultValues) return;
    if (hasUserEdited.current) return;
    setForm({
      firstName: (defaultValues.firstName as string) ?? "",
      lastName: (defaultValues.lastName as string) ?? "",
      age: (defaultValues.age as string) ?? "",
      sex: (defaultValues.sex as string) ?? "",
      email: (defaultValues.email as string) ?? "",
      phone: (defaultValues.phone as string) ?? "",
    });
    setPhotoUrl((defaultValues.profilePhotoUrl as string) ?? "");
  }, [defaultValues]);

  const updateForm = (patch: Partial<typeof form>) => {
    hasUserEdited.current = true;
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const updatePhoto = (url: string) => {
    hasUserEdited.current = true;
    setPhotoUrl(url);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setUploadError("Photo must be under 5 MB");
      return;
    }
    const formData = new FormData();
    formData.append("file", file);
    formData.append("context", "attendee-photo");
    setUploadError("");
    try {
      const token =
        typeof window !== "undefined"
          ? JSON.parse(localStorage.getItem("vims:tokens") ?? "{}")?.accessToken
          : null;
      const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
      const res = await fetch(`${baseUrl}/storage/upload`, {
        method: "POST",
        body: formData,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message ?? "Upload failed");
      updatePhoto(data.url ?? data.data?.url ?? "");
    } catch {
      // Show local preview even when offline / frontend-only mode
      updatePhoto(URL.createObjectURL(file));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onNext({ ...form, age: form.age ? Number(form.age) : null, profilePhotoUrl: photoUrl || null });
  };

  const inputClass =
    "w-full rounded-xl border border-[#DFD7C4] bg-[#FBF9F5] px-3.5 py-2.5 text-sm text-[#0A1628] placeholder:text-[#0E1F3D]/35 focus:border-[#0E1F3D] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0E1F3D]/10 transition-all";
  const labelClass =
    "mb-1.5 block text-[11px] font-bold uppercase tracking-[0.12em] text-[#9A6B3F]";

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#9A6B3F]">
          Profile Setup
        </p>
        <h2 className="mt-1 text-2xl font-extrabold text-[#0A1628] tracking-tight">
          Personal Details
        </h2>
        <p className="mt-1 text-sm text-[#0E1F3D]/65">
          Tell us about yourself so attendees recognize you in the community.
        </p>
      </div>

      {/* Main Card */}
      <div className="rounded-3xl border border-[#E6DEC8] bg-white p-5 sm:p-6 shadow-sm space-y-5">
        {/* Photo Upload */}
        <div className="flex items-center gap-4 pb-4 border-b border-[#EFE9DC]">
          <div className="relative">
            <div className="h-20 w-20 overflow-hidden rounded-2xl bg-[#0E1F3D] p-[2px] shadow-md shadow-[#0A1628]/15">
              {photoUrl ? (
                <img src={photoUrl} alt="Profile" className="h-full w-full rounded-[14px] object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-[14px] bg-[#0E1F3D] text-xl font-extrabold text-[#E6DEC8]">
                  {(form.firstName?.[0] ?? "V").toUpperCase()}
                </div>
              )}
            </div>
            <label className="absolute -bottom-1.5 -right-1.5 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl bg-[#E6DEC8] border-2 border-white text-[#0A1628] shadow-md hover:bg-[#D8CCB0] transition-colors">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
              </svg>
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>
          </div>
          <div>
            <p className="text-sm font-bold text-[#0A1628]">Profile Photo</p>
            <p className="text-xs text-[#0E1F3D]/60 mt-0.5">Tap camera icon to upload (optional)</p>
            {uploadError && <p className="text-xs text-[#BE123C] mt-1">{uploadError}</p>}
          </div>
        </div>

        {/* Name Row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>First Name *</label>
            <input
              type="text"
              required
              value={form.firstName}
              onChange={(e) => updateForm({ firstName: e.target.value })}
              className={inputClass}
              placeholder="Deeksha"
            />
          </div>
          <div>
            <label className={labelClass}>Last Name *</label>
            <input
              type="text"
              required
              value={form.lastName}
              onChange={(e) => updateForm({ lastName: e.target.value })}
              className={inputClass}
              placeholder="Prakash"
            />
          </div>
        </div>

        {/* Age & Gender Row */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Age</label>
            <input
              type="number"
              min="18"
              max="100"
              value={form.age}
              onChange={(e) => updateForm({ age: e.target.value })}
              className={inputClass}
              placeholder="28"
            />
          </div>
          <div>
            <label className={labelClass}>Gender</label>
            <select
              value={form.sex}
              onChange={(e) => updateForm({ sex: e.target.value })}
              className={inputClass}
            >
              <option value="">Select</option>
              {SEX_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Email */}
        <div>
          <label className={labelClass}>Email</label>
          <input
            type="email"
            value={form.email}
            onChange={(e) => updateForm({ email: e.target.value })}
            className={inputClass}
            placeholder="you@company.com"
          />
        </div>

        {/* Phone */}
        <div>
          <label className={labelClass}>Phone *</label>
          <input
            type="tel"
            required
            value={form.phone}
            onChange={(e) => updateForm({ phone: e.target.value })}
            className={inputClass}
            placeholder="+91 98765 43210"
          />
        </div>
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="btn-navy w-full py-3.5 text-sm font-extrabold disabled:opacity-50"
      >
        {isLoading ? "Saving..." : "Continue"}
      </button>
    </form>
  );
}
