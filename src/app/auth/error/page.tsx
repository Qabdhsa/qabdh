import Link from "next/link";

export default function AuthErrorPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950">
      <section className="w-full max-w-lg rounded-3xl bg-white p-8 text-center shadow-xl dark:bg-slate-900">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          تعذر تسجيل الدخول · Sign-in failed
        </h1>
        <p className="mt-4 text-slate-600 dark:text-slate-300">
          تعذر إكمال تسجيل الدخول. ارجع إلى قَـبْـض وحاول مرة أخرى أو أعد تعيين كلمة المرور.
          <br />
          <span lang="en" dir="ltr" className="mt-2 inline-block">
            We could not complete sign-in. Return to Qabdh and try again or reset your password.
          </span>
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/" className="primary-button">العودة · Home</Link>
          <Link href="/en" className="secondary-button">English</Link>
        </div>
      </section>
    </main>
  );
}
