"use client";

import { Suspense, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { VimsLogo } from "@/components/VimsLogo";

function ForgotPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [step, setStep] = useState<1 | 2>(1);
  const [identifier, setIdentifier] = useState(searchParams.get("identifier") ?? "");
  const [resolvedEmail, setResolvedEmail] = useState("");
  const [maskedEmail, setMaskedEmail] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    try {
      const { data } = await apiClient.post<{
        message: string;
        email?: string;
        maskedEmail?: string;
        devOtp?: string;
      }>("/auth/forgot-password", { identifier: identifier.trim() });

      setResolvedEmail(data.email ?? (identifier.includes("@") ? identifier.trim().toLowerCase() : ""));
      setMaskedEmail(data.maskedEmail ?? identifier.trim());
      if (data.devOtp) {
        setDevOtp(data.devOtp);
        setOtp(data.devOtp);
      }
      setStep(2);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Could not send password reset code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);
    try {
      const { data } = await apiClient.post<{ message: string }>("/auth/reset-password", {
        email: resolvedEmail || identifier.trim(),
        otp: otp.trim(),
        newPassword,
      });
      setDoneMsg(data.message);
      setTimeout(() => router.replace("/login"), 1600);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg ?? "Invalid or expired code.");
    } finally {
      setLoading(false);
    }
  }

  const inputCls =
    "w-full rounded-2xl border border-[#DFD7C4] dark:border-white/15 bg-white dark:bg-[#0D1829] px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/60 focus:border-[#0D9488] focus:outline-none";

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F4EE] dark:bg-[#050911] px-4 py-10">
      <div className="w-full max-w-md rounded-3xl ios-glass p-6 sm:p-8 space-y-5">
        <div className="flex flex-col items-center text-center space-y-2">
          <VimsLogo size={42} variant="onLight" />
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            {step === 1 ? "Reset Password" : "Enter Reset OTP"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {step === 1
              ? "Enter your registered email address or mobile number."
              : `Enter the 6-digit code sent to ${maskedEmail || "your email"} and choose a new password.`}
          </p>
        </div>

        {devOtp && step === 2 && (
          <div className="rounded-2xl border border-[#0D9488]/30 bg-[#0D9488]/10 px-4 py-2 text-center text-xs font-bold text-[#0D9488] dark:text-[#5EEAD4]">
            Local Dev Reset OTP: <span className="font-mono tracking-widest">{devOtp}</span>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}
        {doneMsg && (
          <div className="rounded-2xl border border-emerald-300 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {doneMsg}
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <input
              type="text"
              required
              placeholder="Email address or mobile number"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className={inputCls}
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-2xl bg-[#0E1F3D] dark:bg-[#E6DEC8] py-3.5 text-sm font-extrabold text-[#F7F4EE] dark:text-[#0A1628] disabled:opacity-50"
            >
              {loading ? "Sending code…" : "Send Reset OTP"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="space-y-3.5">
            {!resolvedEmail && (
              <input
                type="email"
                required
                placeholder="Confirm your registered email"
                value={resolvedEmail}
                onChange={(e) => setResolvedEmail(e.target.value)}
                className={inputCls}
              />
            )}
            <input
              type="text"
              inputMode="numeric"
              required
              maxLength={6}
              placeholder="6-digit OTP code"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
              className={`${inputCls} text-center font-mono tracking-[0.25em] text-base font-extrabold`}
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="New password (min. 8 characters)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={inputCls}
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={inputCls}
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-2xl bg-[#0D9488] py-3.5 text-sm font-extrabold text-white disabled:opacity-50"
            >
              {loading ? "Updating password…" : "Update Password"}
            </button>
          </form>
        )}

        <p className="text-center text-xs text-muted-foreground pt-2 border-t border-border/60">
          <Link href="/login" className="font-bold text-foreground hover:text-[#0D9488]">
            ← Back to Common Login
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F7F4EE] dark:bg-[#050911]" />}>
      <ForgotPasswordContent />
    </Suspense>
  );
}
