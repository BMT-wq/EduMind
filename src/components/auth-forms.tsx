"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? "Có lỗi xảy ra. Vui lòng thử lại.");
  return data;
}

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-bold text-indigo-700">EduMind</h1>
        <p className="text-sm text-slate-500">&ldquo;Hôm nay tôi nên học gì?&rdquo;</p>
      </div>
      <section className="card">
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
      </section>
    </main>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Đăng nhập">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await postJson("/api/auth/login", { email, password });
            router.push("/dashboard");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Có lỗi xảy ra.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">Mật khẩu</label>
          <input id="password" className="field" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>
      </form>
      <div className="mt-4 flex justify-between text-sm">
        <Link className="text-indigo-600 hover:underline" href="/register">Chưa có tài khoản? Đăng ký</Link>
        <Link className="text-indigo-600 hover:underline" href="/forgot-password">Quên mật khẩu?</Link>
      </div>
    </Shell>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Đăng ký">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await postJson("/api/auth/register", { email, password });
            router.push("/dashboard");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Có lỗi xảy ra.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">Mật khẩu (tối thiểu 8 ký tự)</label>
          <input id="password" className="field" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Đang tạo tài khoản…" : "Đăng ký"}</button>
      </form>
      <p className="mt-4 text-center text-sm">
        <Link className="text-indigo-600 hover:underline" href="/login">Đã có tài khoản? Đăng nhập</Link>
      </p>
    </Shell>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return (
    <Shell title="Quên mật khẩu">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setMessage("");
          try {
            const data = await postJson("/api/auth/forgot-password", { email });
            setMessage(data.message ?? "Đã gửi hướng dẫn đặt lại mật khẩu.");
          } catch (err) {
            setError(err instanceof Error ? err.message : "Có lỗi xảy ra.");
          }
        }}
      >
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        {message && <p className="text-sm text-emerald-700">{message}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full">Gửi hướng dẫn</button>
      </form>
      <p className="mt-4 text-center text-sm">
        <Link className="text-indigo-600 hover:underline" href="/reset-password">Tôi đã có mã đặt lại</Link>
      </p>
    </Shell>
  );
}

export function ResetForm() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Shell title="Đặt lại mật khẩu">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            await postJson("/api/auth/reset-password", { token, password });
            router.push("/login");
          } catch (err) {
            setError(err instanceof Error ? err.message : "Có lỗi xảy ra.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div>
          <label className="label" htmlFor="token">Mã đặt lại</label>
          <input id="token" className="field" required value={token} onChange={(e) => setToken(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="password">Mật khẩu mới (tối thiểu 8 ký tự)</label>
          <input id="password" className="field" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? "Đang lưu…" : "Đặt lại mật khẩu"}</button>
      </form>
    </Shell>
  );
}
