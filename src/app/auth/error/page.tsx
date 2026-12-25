import Link from "next/link";

export default function AuthErrorPage() {
  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 px-4 dark:bg-slate-950">
      <section className="w-full max-w-lg rounded-3xl bg-white p-8 text-center shadow-xl dark:bg-slate-900">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          تعذر تسجيل الدخول · Sign-in failed
        </h1>
        <p className="mt-4 text-slate-600 dark:text-slate-300">
          قد يكون رابط الدخول منتهي الصلاحية أو استُخدم سابقاً. ارجع إلى قَـبْـض واطلب رابطاً جديداً.
          <br />
          <span lang="en" dir="ltr" className="mt-2 inline-block">
            This sign-in link may have expired or already been used. Return to Qabdh and request a new link.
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
