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
  Camera,
  Car,
  CreditCard,
  Download,
  FileSpreadsheet,
  Inbox,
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
  getExportableVerifiedReceipts,
} from './lib/exportReports';
import {
  deleteReceiptImageFromCloud,
  uploadReceiptImageToCloud,
} from './lib/cloudImageStore';
import {
  deleteLocalReceiptImage,
  getLocalReceiptImage,
  saveLocalReceiptImage,
} from './lib/localImageStore';
import {
  getCurrentUsageMonth,
  getPlanById,
  type KepThatPlan,
} from './lib/pricingPlans';
import { buildSampleMileageLogs, buildSampleReceipts } from './lib/sampleReceipts';
import { KEPTHAT_DISCLAIMER } from './lib/cpaPackage';
import {
  normalizeTaxCategory,
  sanitizeMileageLogPayload,
  sanitizeReceiptPayload,
  type BillingCycle,
  type MileageLogEntry,
  type MileageLogFormValues,
  type PlanTier,
  type Receipt,
  type ReceiptFormValues,
  type UserProfile,
  type VehicleDeductionMethod,
} from './types/receipt';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ReceiptLedger3DScene } from './components/ReceiptLedger3DScene';
import { LandingDashboardPreview } from './components/LandingDashboardPreview';
import { PricingComparisonSection } from './components/PricingComparisonSection';
import { DashboardView } from './components/DashboardView';
import { QuickCaptureView } from './components/QuickCaptureView';
import { ReviewInboxView } from './components/ReviewInboxView';
import { ReceiptsLedgerView } from './components/ReceiptsLedgerView';
import { MileageLogView } from './components/MileageLogView';
import { TaxSummaryAndExportView } from './components/TaxSummaryAndExportView';
import { BillingAndPlansView } from './components/BillingAndPlansView';
import { ScanReceiptModal } from './components/ScanReceiptModal';
import { ReceiptDetailDrawer } from './components/ReceiptDetailDrawer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

type NavTab =
  | 'capture'
  | 'inbox'
  | 'dashboard'
  | 'receipts'
  | 'mileage'
  | 'tax-summary'
  | 'exports'
  | 'billing';

const TAB_LABELS: Record<NavTab, string> = {
  capture: 'Quick Capture',
  inbox: 'Review Inbox',
  dashboard: 'Dashboard',
  receipts: 'Receipts Ledger',
  mileage: 'Mileage Log',
  'tax-summary': 'Tax & CPA Summary',
  exports: 'Export & CPA Pack',
  billing: 'Plans & Billing',
};

function KepThatApp() {
  const currentYear = new Date().getFullYear();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingInProvider, setSigningInProvider] = useState<'google' | 'github' | null>(null);
  const isSigningIn = signingInProvider !== null;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileReady, setProfileReady] = useState(false);

  const [allReceipts, setAllReceipts] = useState<Receipt[]>([]);
  const [allMileageLogs, setAllMileageLogs] = useState<MileageLogEntry[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<NavTab>(() =>
    typeof window !== 'undefined' && window.innerWidth < 640 ? 'capture' : 'dashboard'
  );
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

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setProfileReady(false);
        setAllReceipts([]);
        setAllMileageLogs([]);
        setReceiptsLoading(false);
        setShowMainPage(false);
      }
    });
    return unsubscribe;
  }, []);

  // Ensure Firestore user profile exists and sync latest Stripe webhook entitlements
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
          const initialProfile: UserProfile = {
            uid: user!.uid,
            email: (user!.email || `${user!.uid}@users.noreply.github.com`).slice(0, 254),
            displayName: (user!.displayName || 'Business Owner').slice(0, 120),
            businessName: '',
            defaultTaxRate: 25,
            currency: 'USD',
            seededSample: false,
            planTier: 'starter',
            billingCycle: 'monthly',
            ocrScansThisMonth: 0,
            ocrUsageMonth: getCurrentUsageMonth(),
            vehicleDeductionMethod: 'unset',
            vehicleBusinessUsePercent: 100,
            homeOfficeBusinessUsePercent: 25,
          };
          await setDoc(userRef, {
            ...initialProfile,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          if (cancelled) return;
          setProfile(initialProfile);
        }

        // Sync Stripe webhook state to Firestore & client
        try {
          const idToken = await user!.getIdToken();
          const syncResp = await fetch('/api/billing/sync-status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
          });
          if (syncResp.ok) {
            const syncData = (await syncResp.json()) as {
              synced?: boolean;
              planTier?: PlanTier;
              billingCycle?: BillingCycle;
              subscriptionStatus?: string;
            };
            if (syncData.synced && syncData.planTier && !cancelled) {
              setProfile((prev) =>
                prev
                  ? {
                      ...prev,
                      planTier: syncData.planTier,
                      billingCycle: syncData.billingCycle || prev.billingCycle,
                      subscriptionStatus: syncData.subscriptionStatus || prev.subscriptionStatus,
                    }
                  : prev
              );
            }
          }
        } catch {
          // Non-blocking sync
        }

        if (!cancelled) setProfileReady(true);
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
            message: `Payment verified. Your ${getPlanById(data.planTier).name} subscription is active.`,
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

  // Live subscriptions: Receipts & Mileage Logs
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !profileReady) return;

    setReceiptsLoading(true);
    const receiptsPath = `users/${uid}/receipts`;
    const rq = query(collection(db, 'users', uid, 'receipts'), orderBy('date', 'desc'), limit(500));
    const mq = query(collection(db, 'users', uid, 'mileageLogs'), orderBy('date', 'desc'), limit(500));

    const unsubReceipts = onSnapshot(
      rq,
      (snapshot) => {
        const items: Receipt[] = snapshot.docs.map((d) => {
          const raw = d.data() as Omit<Receipt, 'id'>;
          return {
            id: d.id,
            ...raw,
            category: normalizeTaxCategory(raw.category),
          };
        });
        setAllReceipts(items);
        setReceiptsLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, receiptsPath);
      }
    );

    const unsubMileage = onSnapshot(
      mq,
      (snapshot) => {
        const logs: MileageLogEntry[] = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MileageLogEntry, 'id'>),
        }));
        setAllMileageLogs(logs);
      },
      () => {
        // Ignore if user has no mileage logs yet
      }
    );

    return () => {
      unsubReceipts();
      unsubMileage();
    };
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

  const yearMileageLogs = useMemo(
    () => allMileageLogs.filter((m) => m.taxYear === selectedYear),
    [allMileageLogs, selectedYear]
  );

  const needsReviewInboxCount = useMemo(
    () => yearReceipts.filter((r) => !r.isSample && r.status === 'needs_review').length,
    [yearReceipts]
  );

  const exportableYearReceipts = useMemo(
    () => getExportableVerifiedReceipts(yearReceipts),
    [yearReceipts]
  );

  const effectiveTaxRate = profile?.defaultTaxRate ?? 25;
  const activeCurrency = profile?.currency || 'USD';

  const monthlySummaries = useMemo(
    () =>
      computeMonthlySummaries(yearReceipts, effectiveTaxRate, {
        mileageLogs: yearMileageLogs,
      }),
    [yearReceipts, yearMileageLogs, effectiveTaxRate]
  );

  const categorySummaries = useMemo(
    () =>
      computeCategorySummaries(yearReceipts, effectiveTaxRate, {
        mileageLogs: yearMileageLogs,
      }),
    [yearReceipts, yearMileageLogs, effectiveTaxRate]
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
      return `${providerLabel} sign-in is not enabled in Firebase Authentication yet.`;
    }
    if (
      code === 'auth/account-exists-with-different-credential' ||
      msg.includes('account-exists-with-different-credential')
    ) {
      return 'An account already exists with this email under another sign-in method. Please sign in with Google instead.';
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      return 'This app domain is not in Firebase Authorized Domains.';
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

    let cloudImageUrl = '';
    let cloudImagePath = '';
    let cloudImageSynced = false;

    if (localImageDataUrl) {
      await saveLocalReceiptImage(newDocRef.id, localImageDataUrl);
      try {
        const uploaded = await uploadReceiptImageToCloud(user.uid, newDocRef.id, localImageDataUrl);
        cloudImageUrl = uploaded.url;
        cloudImagePath = uploaded.path;
        cloudImageSynced = true;
      } catch (uploadErr) {
        console.warn('Cloud Storage upload fallback (kept locally):', uploadErr);
      }
    }

    const sanitized = sanitizeReceiptPayload(user.uid, {
      ...form,
      hasLocalImage: Boolean(localImageDataUrl),
      cloudImageUrl,
      cloudImagePath,
      cloudImageSynced,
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

  const handleSaveSplitReceipts = async (
    forms: ReceiptFormValues[],
    localImageDataUrl: string | null
  ) => {
    if (!user || forms.length === 0) return;
    const colRef = collection(db, 'users', user.uid, 'receipts');
    const batch = writeBatch(db);
    let primaryCloudUrl = '';
    let primaryCloudPath = '';
    let primaryCloudSynced = false;

    const firstDocRef = doc(colRef);
    if (localImageDataUrl) {
      await saveLocalReceiptImage(firstDocRef.id, localImageDataUrl);
      try {
        const uploaded = await uploadReceiptImageToCloud(
          user.uid,
          firstDocRef.id,
          localImageDataUrl
        );
        primaryCloudUrl = uploaded.url;
        primaryCloudPath = uploaded.path;
        primaryCloudSynced = true;
      } catch (uploadErr) {
        console.warn('Cloud upload failed during hotel split:', uploadErr);
      }
    }

    forms.forEach((form, index) => {
      const targetRef = index === 0 ? firstDocRef : doc(colRef);
      const sanitized = sanitizeReceiptPayload(user.uid, {
        ...form,
        hasLocalImage: Boolean(localImageDataUrl),
        cloudImageUrl: primaryCloudUrl,
        cloudImagePath: primaryCloudPath,
        cloudImageSynced: primaryCloudSynced,
      });
      batch.set(targetRef, {
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();
  };

  const handleUpdateReceipt = async (receiptId: string, form: ReceiptFormValues) => {
    if (!user) return;
    const receiptPath = `users/${user.uid}/receipts/${receiptId}`;
    const docRef = doc(db, 'users', user.uid, 'receipts', receiptId);
    const sanitized = sanitizeReceiptPayload(user.uid, form);

    try {
      await updateDoc(docRef, {
        ...sanitized,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, receiptPath);
    }
  };

  const handleRetryCloudUpload = async (receipt: Receipt) => {
    if (!user) return;
    const localData = await getLocalReceiptImage(receipt.id);
    if (!localData) {
      throw new Error('No local image found on this browser.');
    }
    const uploaded = await uploadReceiptImageToCloud(user.uid, receipt.id, localData);
    await updateDoc(doc(db, 'users', user.uid, 'receipts', receipt.id), {
      cloudImageUrl: uploaded.url,
      cloudImagePath: uploaded.path,
      cloudImageSynced: true,
      updatedAt: serverTimestamp(),
    });
    setSelectedReceipt((prev) =>
      prev && prev.id === receipt.id
        ? { ...prev, cloudImageUrl: uploaded.url, cloudImagePath: uploaded.path, cloudImageSynced: true }
        : prev
    );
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
    const target = allReceipts.find((r) => r.id === receiptId);
    const receiptPath = `users/${user.uid}/receipts/${receiptId}`;
    const docRef = doc(db, 'users', user.uid, 'receipts', receiptId);
    try {
      await deleteDoc(docRef);
      await deleteLocalReceiptImage(receiptId);
      if (target?.cloudImagePath) {
        await deleteReceiptImageFromCloud(target.cloudImagePath);
      }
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

  const handleSaveVehicleMethod = async (
    method: VehicleDeductionMethod,
    businessUsePercent = 100
  ) => {
    if (!user) return;
    await updateDoc(doc(db, 'users', user.uid), {
      vehicleDeductionMethod: method,
      vehicleBusinessUsePercent: businessUsePercent,
      updatedAt: serverTimestamp(),
    });
    setProfile((prev) =>
      prev
        ? {
            ...prev,
            vehicleDeductionMethod: method,
            vehicleBusinessUsePercent: businessUsePercent,
          }
        : prev
    );
  };

  const handleAddMileageLog = async (form: MileageLogFormValues) => {
    if (!user) return;
    const ref = doc(collection(db, 'users', user.uid, 'mileageLogs'));
    const sanitized = sanitizeMileageLogPayload(user.uid, form);
    await setDoc(ref, {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  };

  const handleDeleteMileageLog = async (logId: string) => {
    if (!user) return;
    await deleteDoc(doc(db, 'users', user.uid, 'mileageLogs', logId));
  };

  const handleSeedSampleReceipts = async () => {
    if (!user || profile?.seededSample || isSeeding) return;
    setIsSeeding(true);
    const receiptsPath = `users/${user.uid}/receipts`;
    try {
      const batch = writeBatch(db);
      const samples = buildSampleReceipts(selectedYear);
      const sampleMiles = buildSampleMileageLogs(selectedYear);

      for (const sample of samples) {
        const ref = doc(collection(db, 'users', user.uid, 'receipts'));
        const sanitized = sanitizeReceiptPayload(user.uid, { ...sample, isSample: true });
        batch.set(ref, {
          ...sanitized,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const mile of sampleMiles) {
        const ref = doc(collection(db, 'users', user.uid, 'mileageLogs'));
        const sanitized = sanitizeMileageLogPayload(user.uid, { ...mile, isSample: true });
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

  const handleClearSampleData = async () => {
    if (!user) return;
    const batch = writeBatch(db);
    for (const r of allReceipts) {
      if (r.isSample) {
        batch.delete(doc(db, 'users', user.uid, 'receipts', r.id));
      }
    }
    for (const m of allMileageLogs) {
      if (m.isSample) {
        batch.delete(doc(db, 'users', user.uid, 'mileageLogs', m.id));
      }
    }
    batch.update(doc(db, 'users', user.uid), {
      seededSample: false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    setProfile((prev) => (prev ? { ...prev, seededSample: false } : prev));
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

  const handleSelectPlan = async (plan: KepThatPlan, cycle: BillingCycle) => {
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
              ? 'Switched to KepThat Starter ($0/mo · 12 AI OCR scans/month).'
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

  if (!authReady) {
    return (
      <div className="min-h-screen kepthat-3d-hero flex items-center justify-center">
        <div className="text-sm text-slate-400">Initializing KepThat...</div>
      </div>
    );
  }

  if (!user || showMainPage) {
    return (
      <div className="min-h-screen kepthat-3d-hero text-slate-50 flex flex-col">
        <header className="sticky top-0 z-40 bg-[#090D16]/95 border-b border-slate-800/75">
          <div className="max-w-7xl mx-auto h-16 px-6 lg:px-10 flex items-center justify-between gap-8">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            >
              <img
                src="/pwa-192x192.png"
                alt="KepThat logo"
                className="w-7 h-7 rounded-md shrink-0"
                referrerPolicy="no-referrer"
              />
              <span>KepThat</span>
            </a>

            <nav
              aria-label="Features"
              className="hidden md:flex items-center gap-7 text-sm font-medium text-[#94A3B8]"
            >
              <a href="#dashboard-preview" className="hover:text-white transition-colors">
                Live Dashboard
              </a>
              <a href="#workflow" className="hover:text-white transition-colors">
                Mobile Capture
              </a>
              <a href="#workflow" className="hover:text-white transition-colors">
                CPA Package
              </a>
              <a href="#pricing" className="hover:text-white transition-colors">
                Pricing
              </a>
            </nav>

            {user ? (
              <button
                type="button"
                onClick={handleOpenDashboardFromMain}
                className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer"
              >
                Open Workspace
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={isSigningIn}
                className="px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {isSigningIn ? 'Signing in...' : 'Sign In'}
              </button>
            )}
          </div>
        </header>

        <main id="top" className="flex-1">
          <section className="max-w-7xl mx-auto px-6 lg:px-10 pt-10 pb-12 lg:pt-12 lg:pb-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
              <div className="lg:col-span-6 space-y-6">
                <p className="text-xs font-medium tracking-[0.14em] uppercase text-emerald-400">
                  Mobile-First Receipt OCR &amp; Schedule C Organizer
                </p>

                <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-semibold tracking-tight text-white leading-[1.08] [text-wrap:balance]">
                  Turn a year of saved receipts into organized Schedule C records.
                </h1>

                <p className="text-base sm:text-lg text-[#94A3B8] leading-relaxed max-w-xl">
                  Snap receipts on your phone, back up photos to Cloud Storage, review AI scans in
                  your inbox, track 2026 IRS mileage &amp; 1099 contractors, and export a complete
                  package for your CPA.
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
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer"
                      >
                        Open My Workspace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowMainPage(false);
                          setActiveTab('capture');
                        }}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg cursor-pointer"
                      >
                        <Camera className="w-4 h-4" />
                        Quick Capture
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={isSigningIn}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {signingInProvider === 'google'
                          ? 'Connecting Google...'
                          : 'Continue with Google'}
                      </button>
                      <button
                        type="button"
                        onClick={handleGitHubSignIn}
                        disabled={isSigningIn}
                        className="inline-flex items-center justify-center gap-2 px-5 py-3 min-h-[48px] text-sm font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
                    className="inline-flex items-center justify-center px-4 py-3 min-h-[48px] text-sm font-medium text-slate-200 hover:text-white border border-slate-700 hover:border-slate-500 rounded-lg"
                  >
                    Preview Ledger
                  </a>
                  <div className="w-44">
                    <PWAInstallButton dark />
                  </div>
                </div>

                <p className="text-xs text-[#94A3B8]">
                  Firebase Cloud Storage photo backup · Review Inbox gating · Schedule C &amp; CPA package exports
                </p>
              </div>

              <div className="lg:col-span-6">
                <ReceiptLedger3DScene />
              </div>
            </div>
          </section>

          <LandingDashboardPreview
            year={currentYear}
            onSignInPrompt={user ? handleOpenDashboardFromMain : handleGoogleSignIn}
          />

          <section id="workflow" className="border-t border-slate-800/80 bg-[#090D16]">
            <div className="max-w-7xl mx-auto px-6 lg:px-10 py-14">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85">
                  <div className="text-sm font-semibold text-emerald-400">
                    01. Mobile Capture &amp; Needs Review
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    Every AI scan extracts vendor, tip, tax, FX rate, and category—and queues in
                    your Review Inbox so unconfirmed receipts never inflate tax exports.
                  </p>
                </div>

                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85">
                  <div className="text-sm font-semibold text-[#60A5FA]">
                    02. CPA-Ready Schedule C Rules
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    Splits Meals (50%) from Entertainment (0%), flags equipment over $2,500, logs
                    2026 mileage (72.5¢/76¢), tracks $2,000+ contractors, and checks duplicates.
                  </p>
                </div>

                <div className="rounded-xl p-6 bg-slate-900/55 border border-slate-800/85">
                  <div className="text-sm font-semibold text-teal-400">
                    03. Cloud Photos &amp; CPA Package
                  </div>
                  <p className="text-xs sm:text-sm text-[#94A3B8] mt-2 leading-relaxed">
                    All receipt images back up in Firebase Cloud Storage and bundle into one
                    &ldquo;Send to My CPA&rdquo; file with line totals and open questions.
                  </p>
                </div>
              </div>
            </div>
          </section>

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
          <div className="max-w-7xl mx-auto px-6 lg:px-10 py-6 space-y-2 text-xs text-[#94A3B8]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <span>KepThat · Receipt Capture &amp; Schedule C Expense Organizer</span>
              <span>© {currentYear} KepThat</span>
            </div>
            <p className="text-[11px] text-slate-500">{KEPTHAT_DISCLAIMER}</p>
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
            title="Return to KepThat overview"
            className="w-full px-2 py-1.5 flex items-center gap-2.5 rounded-lg hover:bg-slate-800 transition-colors text-left cursor-pointer"
          >
            <img
              src="/pwa-192x192.png"
              alt="KepThat logo"
              className="w-7 h-7 rounded-md shrink-0"
              referrerPolicy="no-referrer"
            />
            <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              KepThat
            </span>
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1" aria-label="Main navigation">
          {(
            [
              { id: 'capture', label: 'Quick Capture', icon: Camera },
              { id: 'inbox', label: 'Review Inbox', icon: Inbox, badge: needsReviewInboxCount },
              { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
              { id: 'receipts', label: 'Receipts', icon: ReceiptText },
              { id: 'mileage', label: 'Mileage Log', icon: Car },
              { id: 'tax-summary', label: 'Tax & CPA Summary', icon: Scale },
              { id: 'exports', label: 'Export Reports', icon: FileSpreadsheet },
              { id: 'billing', label: 'Plans & Billing', icon: CreditCard },
            ] as Array<{ id: NavTab; label: string; icon: typeof Camera; badge?: number }>
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === item.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-amber-500 text-slate-950 rounded">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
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
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div className="fixed inset-0 bg-slate-900/50" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-64 bg-slate-900 text-slate-100 h-full border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800">
              <button
                type="button"
                onClick={handleOpenMainPage}
                className="flex items-center gap-2 px-1.5 py-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <img
                  src="/pwa-192x192.png"
                  alt="KepThat logo"
                  className="w-6 h-6 rounded-md shrink-0"
                  referrerPolicy="no-referrer"
                />
                <span className="text-lg font-bold text-white">KepThat</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 text-slate-400 hover:text-white"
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
                  className={`w-full flex items-center justify-between text-left px-3 py-2.5 min-h-[44px] text-sm font-medium rounded-lg ${
                    activeTab === tab
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span>{TAB_LABELS[tab]}</span>
                  {tab === 'inbox' && needsReviewInboxCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold bg-amber-500 text-slate-950 rounded">
                      {needsReviewInboxCount}
                    </span>
                  )}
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
                className="w-full px-3 py-2.5 min-h-[44px] text-xs font-medium text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 shrink-0 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 -ml-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-600 hover:text-slate-900 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-medium text-slate-900 truncate">
              <span className="text-slate-400">{selectedYear}</span>
              <span className="mx-2 text-slate-300">/</span>
              <span>{TAB_LABELS[activeTab]}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsScanModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Scan Receipt
          </button>
        </header>

        {/* Toolbar */}
        <div className="px-4 sm:px-8 pt-4 pb-2 flex flex-wrap items-center justify-between gap-3 no-print">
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
                  className={`px-3 py-1 text-xs font-mono tabular-nums font-medium rounded-md cursor-pointer ${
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

          {exportableYearReceipts.length > 0 && (
            <button
              type="button"
              onClick={() =>
                exportDetailedReceiptsCsv(yearReceipts, selectedYear, effectiveTaxRate)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Confirmed CSV ({exportableYearReceipts.length})
            </button>
          )}
        </div>

        {/* Main Viewport */}
        <main className="flex-1 px-4 sm:px-8 py-4 pb-20 lg:pb-8 max-w-7xl w-full mx-auto">
          {activeTab === 'capture' && (
            <QuickCaptureView
              defaultCurrency={activeCurrency}
              planTier={activePlanTier}
              scansUsedThisMonth={scansUsedThisMonth}
              existingReceipts={allReceipts}
              onSaveReceipt={handleSaveReceipt}
              onOcrScanSuccess={handleOcrScanSuccess}
              onOpenInbox={() => setActiveTab('inbox')}
              onUpgradePlan={() => setActiveTab('billing')}
            />
          )}

          {activeTab === 'inbox' && (
            <ReviewInboxView
              year={selectedYear}
              currency={activeCurrency}
              receipts={yearReceipts}
              onQuickVerify={handleQuickVerify}
              onUpdateReceipt={handleUpdateReceipt}
              onSelectReceipt={setSelectedReceipt}
              onOpenQuickCapture={() => setActiveTab('capture')}
            />
          )}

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
              onClearSamples={handleClearSampleData}
            />
          )}

          {activeTab === 'receipts' && (
            <ReceiptsLedgerView
              year={selectedYear}
              currency={activeCurrency}
              receipts={yearReceipts}
              selectedMonth={selectedMonth}
              onSelectMonth={setSelectedMonth}
              onSelectReceipt={setSelectedReceipt}
              onQuickVerify={handleQuickVerify}
              onOpenScanModal={() => setIsScanModalOpen(true)}
            />
          )}

          {activeTab === 'mileage' && (
            <MileageLogView
              year={selectedYear}
              currency={activeCurrency}
              vehicleDeductionMethod={profile?.vehicleDeductionMethod || 'unset'}
              defaultBusinessUsePercent={profile?.vehicleBusinessUsePercent ?? 100}
              mileageLogs={yearMileageLogs}
              onSaveVehicleMethod={handleSaveVehicleMethod}
              onAddMileageLog={handleAddMileageLog}
              onDeleteMileageLog={handleDeleteMileageLog}
            />
          )}

          {(activeTab === 'tax-summary' || activeTab === 'exports') && (
            <TaxSummaryAndExportView
              mode={activeTab}
              year={selectedYear}
              receipts={yearReceipts}
              mileageLogs={yearMileageLogs}
              profile={profile}
              onUpdateProfile={handleUpdateProfile}
              onOpenInbox={() => setActiveTab('inbox')}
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

      <ScanReceiptModal
        isOpen={isScanModalOpen}
        defaultCurrency={activeCurrency}
        planTier={activePlanTier}
        scansUsedThisMonth={scansUsedThisMonth}
        existingReceipts={allReceipts}
        vehicleDeductionMethod={profile?.vehicleDeductionMethod || 'unset'}
        onUpdateVehicleMethod={(m) => handleSaveVehicleMethod(m, profile?.vehicleBusinessUsePercent ?? 100)}
        onClose={() => setIsScanModalOpen(false)}
        onSaveReceipt={handleSaveReceipt}
        onSaveSplitReceipts={handleSaveSplitReceipts}
        onOcrScanSuccess={handleOcrScanSuccess}
        onUpgradePlan={() => setActiveTab('billing')}
      />

      <ReceiptDetailDrawer
        receipt={selectedReceipt}
        allReceipts={allReceipts}
        homeCurrency={activeCurrency}
        onClose={() => setSelectedReceipt(null)}
        onUpdateReceipt={handleUpdateReceipt}
        onDeleteReceipt={handleDeleteReceipt}
        onRetryCloudUpload={handleRetryCloudUpload}
      />

      {/* Mobile Bottom Navigation Bar (5 compact phone-first actions, 56px height) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-14 no-print"
      >
        <button
          type="button"
          onClick={() => setActiveTab('capture')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'capture' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <Camera className="w-4 h-4" />
          <span>Capture</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('inbox')}
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'inbox' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <Inbox className="w-4 h-4" />
          <span>
            Inbox{needsReviewInboxCount > 0 ? ` (${needsReviewInboxCount})` : ''}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'dashboard' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          <span>Overview</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('receipts')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'receipts' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <ReceiptText className="w-4 h-4" />
          <span>Ledger</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('tax-summary')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
            activeTab === 'tax-summary' || activeTab === 'exports' ? 'text-emerald-700' : 'text-slate-500'
          }`}
        >
          <Scale className="w-4 h-4" />
          <span>CPA Pack</span>
        </button>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KepThatApp />
    </ErrorBoundary>
  );
}
