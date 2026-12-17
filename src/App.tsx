import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BarChart3,
  CreditCard,
  Download,
  FileSpreadsheet,
  LogOut,
  Menu,
  Plus,
  ReceiptText,
  Scale,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  githubProvider,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  computeCategorySummaries,
  computeMonthlySummaries,
  exportDetailedReceiptsCsv,
} from './lib/exportReports';
import { deleteLocalReceiptImage, saveLocalReceiptImage } from './lib/localImageStore';
import {
  getCurrentUsageMonth,
  getPlanById,
  type ClearLedgerPlan,
} from './lib/pricingPlans';
import { buildSampleReceipts } from './lib/sampleReceipts';
import {
  sanitizeReceiptPayload,
  type BillingCycle,
  type PlanTier,
  type Receipt,
  type ReceiptFormValues,
  type UserProfile,
} from './types/receipt';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReceiptLedger3DScene } from './components/ReceiptLedger3DScene';
import { LandingDashboardPreview } from './components/LandingDashboardPreview';
import { PricingComparisonSection } from './components/PricingComparisonSection';
import { DashboardView } from './components/DashboardView';
import { ReceiptsLedgerView } from './components/ReceiptsLedgerView';
import { TaxSummaryAndExportView } from './components/TaxSummaryAndExportView';
import { BillingAndPlansView } from './components/BillingAndPlansView';
import { ScanReceiptModal } from './components/ScanReceiptModal';
import { ReceiptDetailDrawer } from './components/ReceiptDetailDrawer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type NavTab = 'dashboard' | 'receipts' | 'tax-summary' | 'exports' | 'billing';

const TAB_LABELS: Record<NavTab, string> = {
  dashboard: 'Dashboard',
  receipts: 'Receipts Ledger',
  'tax-summary': 'Tax Summary',
  exports: 'Export Reports',
  billing: 'Plans & Billing',
};

function ClearLedgerApp() {
  const currentYear = new Date().getFullYear();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingInProvider, setSigningInProvider] = useState<'google' | 'github' | null>(null);
  const isSigningIn = signingInProvider !== null;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileReady, setProfileReady] = useState(false);

  const [allReceipts, setAllReceipts] = useState<Receipt[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);

  const [isScanModalOpen, setIsScanModalOpen] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [showMainPage, setShowMainPage] = useState(false);

  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [landingBillingCycle, setLandingBillingCycle] = useState<BillingCycle>('monthly');
  const [isBusyPlanId, setIsBusyPlanId] = useState<PlanTier | null>(null);
  const [billingNotice, setBillingNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    fetch('/api/billing/config')
      .then((r) => (r.ok ? r.json() : { stripeConfigured: false }))
      .then((data: { stripeConfigured?: boolean }) => {
        setStripeConfigured(Boolean(data?.stripeConfigured));
      })
      .catch(() => {
        setStripeConfigured(false);
      });
  }, []);

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setProfileReady(false);
        setAllReceipts([]);
        setReceiptsLoading(false);
        setShowMainPage(false);
      }
    });
    return unsubscribe;
  }, []);

  // Ensure user profile exists in Firestore once signed in
  useEffect(() => {
    if (!authReady || !user) return;

    let cancelled = false;
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);

    async function ensureProfile() {
      try {
        const snap = await getDoc(userRef);
        if (cancelled) return;

        if (snap.exists()) {
          setProfile(snap.data() as UserProfile);
        } else {
          const initialProfile = {
            uid: user!.uid,
            email: (user!.email || `${user!.uid}@users.noreply.github.com`).slice(0, 254),
            displayName: (user!.displayName || 'Business Owner').slice(0, 120),
            businessName: '',
            defaultTaxRate: 25,
            currency: 'USD',
            seededSample: false,
            planTier: 'starter' as PlanTier,
            billingCycle: 'monthly' as BillingCycle,
            ocrScansThisMonth: 0,
            ocrUsageMonth: getCurrentUsageMonth(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, initialProfile);
          if (cancelled) return;
          setProfile({
            ...initialProfile,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        }
        setProfileReady(true);
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.GET, userPath);
        }
      }
    }

    void ensureProfile();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Verify Stripe checkout redirect when returning from Stripe
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    const params = new URLSearchParams(window.location.search);
    const billingStatus = params.get('billing');
    const sessionId = params.get('session_id');
    if (!billingStatus) return;

    window.history.replaceState({}, '', window.location.pathname);

    if (billingStatus === 'cancelled') {
      setShowMainPage(false);
      setActiveTab('billing');
      setBillingNotice({
        type: 'info',
        message: 'Checkout was cancelled. Your current plan was not changed.',
      });
      return;
    }

    if (billingStatus === 'success' && sessionId) {
      setShowMainPage(false);
      setActiveTab('billing');
      (async () => {
        try {
          const token = await user.getIdToken();
          const resp = await fetch('/api/billing/verify-session', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ sessionId }),
          });
          const data = (await resp.json()) as {
            verified?: boolean;
            planTier?: PlanTier;
            billingCycle?: BillingCycle;
            error?: string;
          };
          if (!resp.ok || !data.verified || !data.planTier) {
            throw new Error(data.error || 'Could not verify payment session.');
          }
          const nextCycle: BillingCycle = data.billingCycle === 'annual' ? 'annual' : 'monthly';
          await updateDoc(doc(db, 'users', user.uid), {
            planTier: data.planTier,
            billingCycle: nextCycle,
            updatedAt: serverTimestamp(),
          });
          setProfile((prev) =>
            prev ? { ...prev, planTier: data.planTier, billingCycle: nextCycle } : prev
          );
          setBillingNotice({
            type: 'success',
            message: `Payment verified. Your ${getPlanById(data.planTier).name} subscription is now active.`,
          });
        } catch (err: unknown) {
          setBillingNotice({
            type: 'error',
            message: err instanceof Error ? err.message : 'Unable to confirm Stripe payment.',
          });
        }
      })();
    }
  }, [authReady, user, profileReady]);

  // Live subscription to user's receipts subcollection
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !profileReady) return;

    setReceiptsLoading(true);
    const receiptsPath = `users/${uid}/receipts`;
    const q = query(collection(db, 'users', uid, 'receipts'), orderBy('date', 'desc'), limit(500));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: Receipt[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Receipt, 'id'>),
        }));
        setAllReceipts(items);
        setReceiptsLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, receiptsPath);
      }
    );

    return unsubscribe;
  }, [authReady, uid, profileReady]);

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1, currentYear - 2]);
    for (const r of allReceipts) {
      if (r.taxYear) years.add(r.taxYear);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [allReceipts, currentYear]);

  const yearReceipts = useMemo(
    () => allReceipts.filter((r) => r.taxYear === selectedYear),
    [allReceipts, selectedYear]
  );

  const effectiveTaxRate = profile?.defaultTaxRate ?? 25;
  const activeCurrency = profile?.currency || 'USD';

  const monthlySummaries = useMemo(
    () => computeMonthlySummaries(yearReceipts, effectiveTaxRate),
    [yearReceipts, effectiveTaxRate]
  );

  const categorySummaries = useMemo(
    () => computeCategorySummaries(yearReceipts, effectiveTaxRate),
    [yearReceipts, effectiveTaxRate]
  );

  const formatAuthError = (err: unknown, providerLabel: string): string | null => {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    const msg = err instanceof Error ? err.message : `Unable to sign in with ${providerLabel}.`;

    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      msg.includes('popup-closed-by-user')
    ) {
      return null;
    }
    if (code === 'auth/operation-not-allowed' || msg.includes('operation-not-allowed')) {
      return `${providerLabel} sign-in is not enabled in Firebase Authentication yet. Enable the ${providerLabel} provider in Firebase Console → Authentication → Sign-in method.`;
    }
    if (
      code === 'auth/account-exists-with-different-credential' ||
      msg.includes('account-exists-with-different-credential')
    ) {
      return 'An account already exists with this email under another sign-in method. Please sign in with Google instead.';
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      return 'This app domain is not in Firebase Authorized Domains. Add it under Authentication → Settings → Authorized domains in the Firebase Console.';
    }
    return msg;
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningInProvider('google');
    try {
      await signInWithPopup(auth, googleProvider);
      setShowMainPage(false);
    } catch (err: unknown) {
      const formatted = formatAuthError(err, 'Google');
      if (formatted) setAuthError(formatted);
    } finally {
      setSigningInProvider(null);
    }
  };

  const handleGitHubSignIn = async () => {
    setAuthError(null);
    setSigningInProvider('github');
    try {
      await signInWithPopup(auth, githubProvider);
      setShowMainPage(false);
    } catch (err: unknown) {
      const formatted = formatAuthError(err, 'GitHub');
      if (formatted) setAuthError(formatted);
    } finally {
      setSigningInProvider(null);
    }
  };

  const handleOpenMainPage = () => {
    setMobileNavOpen(false);
    setShowMainPage(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDashboardFromMain = () => {
    setActiveTab('dashboard');
    setShowMainPage(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const handleSaveReceipt = async (
    form: ReceiptFormValues,
    localImageDataUrl: string | null
  ) => {
    if (!user) return;
    const colRef = collection(db, 'users', user.uid, 'receipts');
    const newDocRef = doc(colRef);
    const receiptPath = `users/${user.uid}/receipts/${newDocRef.id}`;

    if (localImageDataUrl) {
      await saveLocalReceiptImage(newDocRef.id, localImageDataUrl);
    }

    const sanitized = sanitizeReceiptPayload(user.uid, {
      ...form,
      hasLocalImage: Boolean(localImageDataUrl),
    });

    try {
      await setDoc(newDocRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSelectedYear(sanitized.taxYear);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, receiptPath);
    }
  };

  const handleUpdateReceipt = async (receiptId: string, form: ReceiptFormValues) => {
    if (!user) return;
    const receiptPath = `users/${user.uid}/receipts/${receiptId}`;
    const docRef = doc(db, 'users', user.uid, 'receipts', receiptId);
    const sanitized = sanitizeReceiptPayload(user.uid, form);

    try {
      await updateDoc(docRef, {
        vendor: sanitized.vendor,
        date: sanitized.date,
        taxYear: sanitized.taxYear,
        month: sanitized.month,
        amount: sanitized.amount,
        taxAmount: sanitized.taxAmount,
        currency: sanitized.currency,
        category: sanitized.category,
        deductiblePercent: sanitized.deductiblePercent,
        deductibleAmount: sanitized.deductibleAmount,
        status: sanitized.status,
        paymentMethod: sanitized.paymentMethod,
        receiptNumber: sanitized.receiptNumber,
        notes: sanitized.notes,
        lineItemsSummary: sanitized.lineItemsSummary,
        ocrConfidence: sanitized.ocrConfidence,
        hasLocalImage: sanitized.hasLocalImage,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, receiptPath);
    }
  };

  const handleQuickVerify = async (receipt: Receipt) => {
    if (!user) return;
    const receiptPath = `users/${user.uid}/receipts/${receipt.id}`;
    const docRef = doc(db, 'users', user.uid, 'receipts', receipt.id);
    try {
      await updateDoc(docRef, {
        status: 'verified',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, receiptPath);
    }
  };

  const handleDeleteReceipt = async (receiptId: string) => {
    if (!user) return;
    const receiptPath = `users/${user.uid}/receipts/${receiptId}`;
    const docRef = doc(db, 'users', user.uid, 'receipts', receiptId);
    try {
      await deleteDoc(docRef);
      await deleteLocalReceiptImage(receiptId);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, receiptPath);
    }
  };

  const handleUpdateProfile = async (updates: {
    businessName: string;
    defaultTaxRate: number;
    currency: string;
  }) => {
    if (!user) return;
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    try {
      await updateDoc(userRef, {
        businessName: updates.businessName,
        defaultTaxRate: updates.defaultTaxRate,
        currency: updates.currency,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              businessName: updates.businessName,
              defaultTaxRate: updates.defaultTaxRate,
              currency: updates.currency,
            }
          : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  };

  const handleSeedSampleReceipts = async () => {
    if (!user || profile?.seededSample || isSeeding) return;
    setIsSeeding(true);
    const receiptsPath = `users/${user.uid}/receipts`;
    try {
      const batch = writeBatch(db);
      const samples = buildSampleReceipts(selectedYear);

      for (const sample of samples) {
        const ref = doc(collection(db, 'users', user.uid, 'receipts'));
        const sanitized = sanitizeReceiptPayload(user.uid, sample);
        batch.set(ref, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.update(doc(db, 'users', user.uid), {
        seededSample: true,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setProfile((prev) => (prev ? { ...prev, seededSample: true } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, receiptsPath);
    } finally {
      setIsSeeding(false);
    }
  };

  const currentUsageMonth = getCurrentUsageMonth();
  const activePlanTier: PlanTier = profile?.planTier || 'starter';
  const activePlan = getPlanById(activePlanTier);
  const scansUsedThisMonth =
    profile?.ocrUsageMonth === currentUsageMonth ? Math.max(0, profile?.ocrScansThisMonth ?? 0) : 0;

  const handleOcrScanSuccess = async () => {
    if (!user) return;
    const monthNow = getCurrentUsageMonth();
    const nextCount =
      profile?.ocrUsageMonth === monthNow ? (profile?.ocrScansThisMonth ?? 0) + 1 : 1;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        ocrScansThisMonth: nextCount,
        ocrUsageMonth: monthNow,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev ? { ...prev, ocrScansThisMonth: nextCount, ocrUsageMonth: monthNow } : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleSelectPlan = async (plan: ClearLedgerPlan, cycle: BillingCycle) => {
    if (!user) {
      setActiveTab('billing');
      await handleGoogleSignIn();
      return;
    }

    setIsBusyPlanId(plan.id);
    setBillingNotice(null);

    try {
      if (plan.id === 'starter' || !stripeConfigured) {
        await updateDoc(doc(db, 'users', user.uid), {
          planTier: plan.id,
          billingCycle: cycle,
          updatedAt: serverTimestamp(),
        });
        setProfile((prev) =>
          prev ? { ...prev, planTier: plan.id, billingCycle: cycle } : prev
        );
        setShowMainPage(false);
        setActiveTab('billing');
        setBillingNotice({
          type: plan.id === 'starter' ? 'success' : 'info',
          message:
            plan.id === 'starter'
              ? 'Switched to Kepthat Starter ($0/mo · 12 AI OCR scans/month).'
              : `Previewing ${plan.name} (${cycle}) in sandbox mode. Add STRIPE_SECRET_KEY in Settings > Secrets to charge live cards.`,
        });
        return;
      }

      const idToken = await user.getIdToken();
      const resp = await fetch('/api/billing/create-checkout-session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ planTier: plan.id, billingCycle: cycle }),
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        throw new Error(data.error || 'Could not start checkout session.');
      }
      window.location.assign(data.url);
    } catch (err: unknown) {
      setBillingNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update subscription.',
      });
    } finally {
      setIsBusyPlanId(null);
    }
  };

  // Loading auth gate
  if (!authReady) {
    return (
      <div className="min-h-screen clearledger-3d-hero flex items-center justify-center">
        <div className="text-sm text-slate-400">Initializing Kepthat...</div>
      </div>
    );
  }

  // Main 3D Landing & Overview Page (shown before login, or when clicking "Kepthat" logo)
  if (!user || showMainPage) {
    return (
      <div className="min-h-screen clearledger-3d-hero text-slate-50 flex flex-col">
        {/* Top Bar Contract: 3 zones */}
        <header className="sticky top-0 z-40 bg-[#090D16]/95 border-b border-slate-800/75">
          <div className="max-w-7xl mx-auto h-16 px-6 lg:px-10 flex items-center justify-between gap-8">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <img
                src="/pwa-192x192.png"
                alt="Kepthat logo"
                className="w-7 h-7 rounded-md shrink-0"
                referrerPolicy="no-referrer"
              />
              <span>Kepthat</span>
            </a>

            <nav
              aria-label="Features"
              className="hidden md:flex items-center gap-7 text-sm font-medium text-[#94A3B8]"
            >
              <a
                href="#dashboard-preview"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Live Dashboard
              </a>
              <a
                href="#workflow"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                OCR Scanning
              </a>
              <a
                href="#workflow"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Tax Categories
              </a>
              <a
                href="#pricing"
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                Pricing
              </a>
            </nav>

            {user ? (
              <button
                type="button"
                onClick={handleOpenDashboardFromMain}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Dashboard
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isSigningIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
              >
                {isSigningIn ? 'Signing in...' : 'Sign In'}
              </button>
            )}
          </div>
        </header>

        <main id="top" className="flex-1">
          {/* Split Hero with Interactive 3D Receipt & Deduction Charts Scene */}
          <section className="max-w-7xl mx-auto px-6 lg:px-10 pt-10 pb-12 lg:pt-12 lg:pb-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              <div className="lg:col-span-6 space-y-6">
                <p className="text-xs font-medium tracking-[0.14em] uppercase text-emerald-400">
                  Automated Receipt OCR &amp; Tax Ledger
                </p>

                <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-semibold tracking-tight text-white leading-[1.08] [text-wrap:balance]">
                  Turn a year of saved receipts into audit-ready tax deductions.
                </h1>

                <p className="text-base sm:text-lg text-[#94A3B8] leading-relaxed max-w-xl">
                  Upload receipt photos for instant OCR extraction of vendors, dates, and totals.
                  Categorize deductions against Schedule C lines, track monthly spending trends, and
                  export clean spreadsheets anytime with encrypted cloud backup.
                </p>

                {authError && (
                  <div className="p-3.5 text-xs text-red-200 bg-red-950/60 border border-red-800/80 rounded-lg max-w-md">
                    {authError}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {user ? (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenDashboardFromMain}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Open My Dashboard
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMainPage(false);
                          setIsScanModalOpen(true);
                        }}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        Scan Receipt
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isSigningIn}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {signingInProvider === 'google'
                          ? 'Connecting Google...'
                          : 'Continue with Google'}
                      </button>
                      <button
                        type="button"
                        onClick={handleGitHubSignIn}
                        disabled={isSigningIn}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <svg
                          className="w-4 h-4 shrink-0"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path
                            fillRule="evenodd"
                            clipRule="evenodd"
                            d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                          />
                        </svg>
                        {signingInProvider === 'github'
                          ? 'Connecting GitHub...'
                          : 'Continue with GitHub'}
                      </button>
                    </>
                  )}
                  <a
                    href="#dashboard-preview"
                    className="inline-flex items-center justify-center px-4 py-3 text-sm font-medium text-slate-200 hover:text-white border border-slate-700 hover:border-slate-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    View Dashboard Charts
                  </a>
                  <div className="w-44">
                    <PWAInstallButton dark />
                  </div>
                </div>

                <p className="text-xs text-[#94A3B8]">
                  Private per-user cloud ledger · Schedule C categories · Instant CSV &amp; PDF exports
                </p>
              </div>

              <div className="lg:col-span-6">
                <ReceiptLedger3DScene />
              </div>
            </div>
          </section>

          {/* Live Interactive Dashboard Preview with Bar & Pie Charts */}
          <LandingDashboardPreview
            year={currentYear}
            onSignInPrompt={user ? handleOpenDashboardFromMain : handleGoogleSignIn}
          />

          {/* 3-Card Workspace Overview */}
          <section id="workflow" className="border-t border-slate-800/80 bg-[#090D16]">
            <div className="max-w-7xl mx-auto px-6 lg:px-10 py-14">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85 hover:border-[#3B82F6]/50 transition-colors">
                  <div className="text-sm font-semibold text-emerald-400">
                    01. Automated Receipt OCR
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    Drop photos or PDFs of receipts to extract vendor name, date, sales tax, line
                    items, and suggested tax category automatically.
                  </p>
                </div>

                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85 hover:border-[#3B82F6]/50 transition-colors">
                  <div className="text-sm font-semibold text-[#60A5FA]">
                    02. Monthly Deduction Dashboard
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    Inspect month-by-month gross vs. deductible expenses and estimated tax savings
                    across the entire tax year.
                  </p>
                </div>

                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85 hover:border-[#3B82F6]/50 transition-colors">
                  <div className="text-sm font-semibold text-teal-400">
                    03. Cloud Backup &amp; Tax Exports
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    Every receipt is backed up to your private cloud ledger and exports cleanly to
                    CSV, JSON, or printable tax summary reports.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Competitive Pricing & Market Comparison */}
          <section id="pricing" className="border-t border-slate-800/80 bg-[#090D16]">
            <div className="max-w-7xl mx-auto px-6 lg:px-10 py-14">
              <PricingComparisonSection
                variant="dark"
                billingCycle={landingBillingCycle}
                onChangeBillingCycle={setLandingBillingCycle}
                currentPlanTier={user ? activePlanTier : undefined}
                isBusyPlanId={isBusyPlanId}
                stripeConfigured={stripeConfigured}
                onSelectPlan={(plan) => void handleSelectPlan(plan, landingBillingCycle)}
              />
            </div>
          </section>
        </main>

        <footer className="border-t border-slate-800/80 bg-[#090D16]">
          <div className="max-w-7xl mx-auto px-6 lg:px-10 py-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#94A3B8]">
            <span>Kepthat · Encrypted Per-User Receipt &amp; Deduction Ledger</span>
            <span>© {currentYear} Kepthat</span>
          </div>
        </footer>

        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#eef2f7] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col bg-slate-900 text-slate-100 border-r border-slate-800 shrink-0 no-print">
        <div className="h-16 px-4 flex items-center border-b border-slate-800">
          <button
            type="button"
            onClick={handleOpenMainPage}
            title="Return to Kepthat main page"
            className="w-full px-2 py-1.5 flex items-center gap-2.5 rounded-lg hover:bg-slate-800 transition-colors text-left cursor-pointer"
          >
            <img
              src="/pwa-192x192.png"
              alt="Kepthat logo"
              className="w-7 h-7 rounded-md shrink-0"
              referrerPolicy="no-referrer"
            />
            <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Kepthat
            </span>
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Main navigation">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'dashboard'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <BarChart3 className="w-4 h-4 shrink-0" />
            Dashboard
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('receipts')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'receipts'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <ReceiptText className="w-4 h-4 shrink-0" />
            Receipts
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('tax-summary')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'tax-summary'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Scale className="w-4 h-4 shrink-0" />
            Tax Summary
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('exports')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'exports'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            Export Reports
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('billing')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'billing'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <CreditCard className="w-4 h-4 shrink-0" />
            Plans &amp; Billing
          </button>
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('billing')}
            className="w-full text-left rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700/80 p-2.5 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-emerald-400">{activePlan.name}</span>
              <span className="font-mono tabular-nums text-slate-300">
                {scansUsedThisMonth}/{activePlan.ocrLimitPerMonth} OCR
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-700 rounded-full overflow-hidden mt-1.5">
              <div
                className="h-full bg-emerald-500"
                style={{
                  width: `${Math.min(100, Math.round((scansUsedThisMonth / activePlan.ocrLimitPerMonth) * 100))}%`,
                }}
              />
            </div>
          </button>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {profile?.businessName || user.displayName || 'Account'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {user.email || profile?.email || 'Signed in'}
            </div>
          </div>
          <PWAInstallButton dark />
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative w-64 bg-slate-900 text-slate-100 h-full border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
              <button
                type="button"
                onClick={handleOpenMainPage}
                className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <img
                  src="/pwa-192x192.png"
                  alt="Kepthat logo"
                  className="w-6 h-6 rounded-md shrink-0"
                  referrerPolicy="no-referrer"
                />
                <span className="text-lg font-bold text-white">Kepthat</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-4 space-y-1">
              {(Object.keys(TAB_LABELS) as NavTab[]).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 text-sm font-medium rounded-lg ${
                    activeTab === tab
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  {TAB_LABELS[tab]}
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-800 space-y-2.5">
              <div className="text-xs text-slate-400 truncate">
                {user.email || profile?.email || 'Signed in'}
              </div>
              <PWAInstallButton dark />
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full px-3 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action button on right */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-8 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-900 truncate">
              <span className="text-slate-400">{selectedYear} Tax Year</span>
              <span className="mx-2 text-slate-300">/</span>
              <span>{TAB_LABELS[activeTab]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsScanModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Scan Receipt
          </button>
        </header>

        {/* Workspace Toolbar below header */}
        <div className="px-4 sm:px-8 pt-6 pb-2 flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">Tax Year</span>
            <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg">
              {availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setSelectedYear(yr);
                    setSelectedMonth(null);
                  }}
                  className={`px-3 py-1 text-xs font-mono tabular-nums font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedYear === yr
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            {yearReceipts.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  exportDetailedReceiptsCsv(yearReceipts, selectedYear, effectiveTaxRate)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export {selectedYear} CSV
              </button>
            )}
          </div>
        </div>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-4 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              year={selectedYear}
              currency={activeCurrency}
              taxRatePercent={effectiveTaxRate}
              receipts={yearReceipts}
              allReceiptsCount={allReceipts.length}
              monthlySummaries={monthlySummaries}
              categorySummaries={categorySummaries}
              selectedMonth={selectedMonth}
              seededSample={Boolean(profile?.seededSample)}
              isLoading={receiptsLoading}
              isSeeding={isSeeding}
              onSelectMonth={setSelectedMonth}
              onOpenScanModal={() => setIsScanModalOpen(true)}
              onSelectReceipt={setSelectedReceipt}
              onNavigateTab={setActiveTab}
              onSeedSamples={handleSeedSampleReceipts}
            />
          )}

          {activeTab === 'receipts' && (
            <ReceiptsLedgerView
              year={selectedYear}
              receipts={yearReceipts}
              selectedMonth={selectedMonth}
              onSelectMonth={setSelectedMonth}
              onSelectReceipt={setSelectedReceipt}
              onQuickVerify={handleQuickVerify}
              onOpenScanModal={() => setIsScanModalOpen(true)}
            />
          )}

          {(activeTab === 'tax-summary' || activeTab === 'exports') && (
            <TaxSummaryAndExportView
              mode={activeTab}
              year={selectedYear}
              receipts={yearReceipts}
              monthlySummaries={monthlySummaries}
              categorySummaries={categorySummaries}
              profile={profile}
              onUpdateProfile={handleUpdateProfile}
            />
          )}

          {activeTab === 'billing' && (
            <BillingAndPlansView
              profile={profile}
              stripeConfigured={stripeConfigured}
              billingNotice={billingNotice}
              isBusyPlanId={isBusyPlanId}
              onSelectPlan={handleSelectPlan}
              onDismissNotice={() => setBillingNotice(null)}
            />
          )}
        </main>
      </div>

      {/* OCR Scan & Add Receipt Modal */}
      <ScanReceiptModal
        isOpen={isScanModalOpen}
        defaultCurrency={activeCurrency}
        planTier={activePlanTier}
        scansUsedThisMonth={scansUsedThisMonth}
        onClose={() => setIsScanModalOpen(false)}
        onSaveReceipt={handleSaveReceipt}
        onOcrScanSuccess={handleOcrScanSuccess}
        onUpgradePlan={() => setActiveTab('billing')}
      />

      {/* Receipt Inspection & Edit Drawer */}
      <ReceiptDetailDrawer
        receipt={selectedReceipt}
        onClose={() => setSelectedReceipt(null)}
        onUpdateReceipt={handleUpdateReceipt}
        onDeleteReceipt={handleDeleteReceipt}
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-14 no-print"
      >
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'dashboard' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('receipts')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'receipts' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <ReceiptText className="w-4 h-4" />
          <span>Receipts</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tax-summary')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'tax-summary' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <Scale className="w-4 h-4" />
          <span>Tax</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('exports')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'exports' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Exports</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('billing')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'billing' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <CreditCard className="w-4 h-4" />
          <span>Plans</span>
        </button>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClearLedgerApp />
    </ErrorBoundary>
  );
}
