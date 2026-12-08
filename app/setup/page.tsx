export default function SetupPage() {
  return (
    <main className="mx-auto max-w-xl p-8">
      <div className="card space-y-3">
        <h1>Configuration required</h1>
        <p className="text-sm text-slate-600">
          Supabase environment variables are missing. Copy <code>.env.example</code> to <code>.env.local</code> (or set
          them in Vercel → Project → Settings → Environment Variables) and restart the server. See the README for the
          full setup guide.
        </p>
        <ul className="list-disc pl-5 text-sm text-slate-600">
          <li>NEXT_PUBLIC_SUPABASE_URL</li>
          <li>NEXT_PUBLIC_SUPABASE_ANON_KEY</li>
          <li>SUPABASE_SERVICE_ROLE_KEY</li>
        </ul>
      </div>
    </main>
  );
}
