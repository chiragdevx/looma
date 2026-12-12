import React, { useEffect } from 'react';
import { ArrowLeft, ShieldCheck, FileText } from 'lucide-react';

export default function LegalPages({ type = 'privacy' }) {
  const isPrivacy = type === 'privacy';
  const title = isPrivacy ? 'Privacy Policy' : 'Terms of Service';

  useEffect(() => {
    document.title = `${title} | LOOMA`;
    if (isPrivacy && window.location.hash === '#data-deletion') {
      document.getElementById('data-deletion')?.scrollIntoView();
    }
  }, [title, isPrivacy]);

  return (
    <div className="min-h-screen bg-[var(--app-bg)] text-[var(--text-primary)] antialiased p-6 sm:p-10">
      <div className="max-w-3xl mx-auto bg-[var(--surface)] border border-[var(--border)] rounded-3xl shadow-xl p-7 sm:p-10 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-display font-black text-lg">
              L
            </div>
            <div>
              <h1 className="text-xl font-display font-extrabold tracking-tight">
                {title}
              </h1>
              <p className="text-xs text-[var(--text-muted)]">
                LOOMA Commerce Intelligence · Green Pixxel
              </p>
            </div>
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border border-[var(--border)] bg-[var(--surface-subtle)] hover:bg-[var(--hover)] transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to LOOMA</span>
          </a>
        </div>

        {isPrivacy ? (
          <div className="space-y-4 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
            <div className="flex items-center gap-2 text-emerald-500 font-bold text-xs uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Data Privacy & Tenant Isolation</span>
            </div>
            <p>
              LOOMA (&ldquo;we&rdquo;, &ldquo;our&rdquo;) provides multi-channel financial analytics and P&amp;L intelligence for D2C e-commerce brands at <strong>looma.greenpixxel.com</strong>.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">1. Information We Collect</h2>
            <p>
              When you sign in with Google or email, we store your name, email address, and profile avatar to authenticate your session. When you connect Shopify, Shiprocket, or Meta Ads to your workspace, we store encrypted API tokens and synced order/logistics/ad metrics strictly scoped to your isolated workspace.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">2. How We Use Information</h2>
            <p>
              Your data is used solely to compute your workspace&apos;s P&amp;L, unit economics, delivery rates, and reconciliation dashboards. We never sell, rent, or share merchant data with third parties or other workspaces.
            </p>
            <p>
              When you connect Meta Ads, LOOMA uses your Facebook profile to identify the connection, lists the ad accounts you can access, and imports reporting data for the accounts you select. The reports include ad spend, performance metrics, and campaign details for your workspace.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">3. Security &amp; Contact</h2>
            <p>
              Sessions use HttpOnly cookies and stored provider tokens are encrypted at rest. For privacy questions, contact <a href="mailto:greenpixxelagency@gmail.com" className="text-emerald-500 underline">greenpixxelagency@gmail.com</a>.
            </p>
            <section aria-labelledby="data-deletion" className="space-y-3">
              <h2 id="data-deletion" className="text-sm font-bold text-[var(--text-primary)] pt-2">4. Request deletion of Meta Ads data</h2>
              <p>
                Email <a href="mailto:greenpixxelagency@gmail.com?subject=LOOMA%20Meta%20Ads%20data%20deletion" className="text-emerald-500 underline">greenpixxelagency@gmail.com</a> with the subject “LOOMA Meta Ads data deletion.” Include the email you use for LOOMA, your workspace name, and the ad account or data you want deleted. We will verify the request and email you the outcome. Please keep passwords and access tokens out of your message.
              </p>
              <p>
                You can stop future imports from <strong>Connections → Meta Ads → Disconnect Integration</strong>. Send a deletion request to remove data that LOOMA already imported.
              </p>
            </section>
          </div>
        ) : (
          <div className="space-y-4 text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
            <div className="flex items-center gap-2 text-emerald-500 font-bold text-xs uppercase tracking-wider">
              <FileText className="w-4 h-4" />
              <span>Service Terms</span>
            </div>
            <p>
              By accessing or using LOOMA at <strong>looma.greenpixxel.com</strong>, you agree to these Terms of Service.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">1. Workspace Accounts</h2>
            <p>
              You are responsible for maintaining the security of your account credentials, workspace invitations, and connected store/ad API integrations.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">2. Acceptable Use</h2>
            <p>
              You may only connect commerce, logistics, and advertising accounts that you are authorized to access and manage.
            </p>
            <h2 className="text-sm font-bold text-[var(--text-primary)] pt-2">3. Contact</h2>
            <p>
              For support or account inquiries, contact <a href="mailto:greenpixxelagency@gmail.com" className="text-emerald-500 underline">greenpixxelagency@gmail.com</a>.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
