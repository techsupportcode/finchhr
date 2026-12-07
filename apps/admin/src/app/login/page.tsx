"use client";

import { ArrowLeft, CircleAlert, Loader2, ShieldCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/providers/auth";

const COMPANIES = ["Finchglow Travels", "FCM Nigeria", "Finchglow Holidays", "Travelden", "Lagos Aviation Academy", "Finchglobal"];

export default function LoginPage() {
  const { status, challenge, start, verify, reset, signOut, me } = useAuth();
  const router = useRouter();
  const [staffId, setStaffId] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "ready") router.replace("/");
  }, [status, router]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (staffId.trim().length < 2) return setError("Enter your Staff ID.");
    setBusy(true);
    setError(null);
    try {
      const err = await start(staffId);
      if (err) setError(err);
    } catch {
      setError("Couldn't reach FinchHR. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  const check = async (value: string) => {
    if (value.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      const err = await verify(value);
      if (err) {
        setError(err);
        setCode("");
      }
    } catch {
      setError("Couldn't reach FinchHR. Check your connection.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-screen">
      <section className="auth-left">
        <div className="flex w-fit items-center gap-2.5 text-primary">
          <span className="relative grid size-9 place-items-center rounded-[10px] bg-primary text-lg font-semibold text-primary-foreground">
            F<span className="absolute right-[7px] bottom-[7px] size-1.5 rounded-full bg-[#E2862F]" />
          </span>
          <span className="text-xl font-semibold">FinchHR</span>
        </div>

        <div className="auth-form-region">
          <div className="w-full max-w-[400px]">
            {status === "no_access" ? (
              <>
                <h1 className="text-[26px] font-semibold leading-tight">This console is for HR</h1>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                  {me ? `${me.first_name}, your` : "Your"} account doesn&apos;t have an HR or admin role. Use the FinchHR app on your phone for your attendance and leave.
                </p>
                <Button variant="outline" className="mt-7 w-full" onClick={() => signOut()}>
                  Sign in as someone else
                </Button>
              </>
            ) : !challenge ? (
              <form onSubmit={send}>
                <h1 className="text-[26px] font-semibold leading-tight">Sign in to FinchHR</h1>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">Enter your Staff ID. We&apos;ll send a 6-digit code to your phone.</p>
                <div className="mt-7 space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="staff-id" className="text-[13px] font-medium">
                      Staff ID
                    </Label>
                    <Input
                      id="staff-id"
                      autoFocus
                      autoComplete="off"
                      placeholder="e.g. FGL0123"
                      value={staffId}
                      onChange={(e) => {
                        setStaffId(e.target.value.toUpperCase());
                        setError(null);
                      }}
                      className="auth-input uppercase"
                    />
                  </div>
                  {error ? <ErrorLine message={error} /> : null}
                  <Button type="submit" variant="plain" className="btn-primary w-full" disabled={busy}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                    Send code
                  </Button>
                  <p className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
                    <ShieldCheck className="mt-0.5 size-4 shrink-0" />
                    No passwords. Only People &amp; Culture and admins can use the console, and sessions end after 8 hours.
                  </p>
                </div>
              </form>
            ) : (
              <div>
                <button onClick={() => { reset(); setCode(""); setError(null); }} className="mb-6 inline-flex items-center gap-2 text-[12px] text-primary">
                  <ArrowLeft className="size-3.5" /> Use a different Staff ID
                </button>
                <h1 className="text-[26px] font-semibold leading-tight">{challenge.firstName ? `Hi ${challenge.firstName}, check your phone` : "Check your phone"}</h1>
                <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                  {challenge.maskedPhone ? `We sent a 6-digit code to ${challenge.maskedPhone}.` : "Enter the 6-digit code."}
                </p>
                {challenge.devCode ? (
                  <p className="mt-4 rounded-[10px] bg-warning-soft px-3 py-2 text-[12px] text-warning">Test account. Your code is {challenge.devCode}.</p>
                ) : null}
                <div className="mt-7 space-y-5">
                  <InputOTP
                    maxLength={6}
                    value={code}
                    autoFocus
                    disabled={busy}
                    onChange={(v) => {
                      const clean = v.replace(/\D/g, "");
                      setCode(clean);
                      setError(null);
                      if (clean.length === 6) check(clean);
                    }}
                  >
                    <InputOTPGroup>
                      {[0, 1, 2, 3, 4, 5].map((i) => (
                        <InputOTPSlot key={i} index={i} className="size-12 text-lg" />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                  {error ? <ErrorLine message={error} /> : null}
                  <Button variant="plain" className="btn-primary w-full" disabled={busy || code.length !== 6} onClick={() => check(code)}>
                    {busy ? <Loader2 className="size-4 animate-spin" /> : null}
                    Sign in
                  </Button>
                  <button className="w-full text-center text-[12px] font-medium text-primary" onClick={() => { setCode(""); send(); }} disabled={busy}>
                    Send a new code
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        <footer className="text-[11px] text-muted-foreground">© 2026 Finchglow Holdings · Access is managed by People &amp; Culture</footer>
      </section>

      <aside className="auth-right">
        <div>
          <span className="mb-6 block text-[64px] leading-none text-auth-muted" aria-hidden="true">
            &ldquo;
          </span>
          <h2 className="max-w-lg text-[38px] font-medium leading-[1.3]">One place for every person in the group.</h2>
          <p className="mt-6 max-w-lg text-[13px] leading-7 text-auth-muted">
            Attendance, leave and people records for every Finchglow company, with the app in every staff member&apos;s pocket.
          </p>
          <div className="mt-7 flex max-w-lg flex-wrap gap-2">
            {COMPANIES.map((name) => (
              <span key={name} className="rounded-full border border-auth-muted/30 px-3 py-1.5 text-[11px] text-auth-muted">
                {name}
              </span>
            ))}
          </div>
        </div>
        <div className="absolute bottom-10 left-14 flex items-center gap-3 rounded-[14px] bg-card px-4 py-3.5 text-card-foreground shadow-sm">
          <span className="grid size-8 place-items-center rounded-lg bg-primary-soft text-primary">
            <Users className="size-4" />
          </span>
          <p className="text-[12px] font-medium">FinchHR replaces SeamlessHR and FinchTrack</p>
        </div>
      </aside>
    </div>
  );
}

function ErrorLine({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-[14px] border border-danger/15 bg-danger-soft px-3.5 py-3 text-[12px] text-danger">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      {message}
    </div>
  );
}
