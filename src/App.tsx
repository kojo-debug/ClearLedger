import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { ArrowLeft, ClipboardCheck, FileText, Home, Menu, ScanLine } from 'lucide-react';
import {
  auth,
  db,
  githubProvider,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { deleteReceiptImageFromCloud, uploadReceiptImageToCloud } from './lib/cloudImageStore';
import { deleteLocalReceiptImage, getLocalReceiptImage, saveLocalReceiptImage } from './lib/localImageStore';
import { getCurrentUsageMonth, getPlanById, type KepThatPlan } from './lib/pricingPlans';
import { buildSampleMileageLogs, buildSampleReceipts } from './lib/sampleReceipts';
import { applyVehicleMethod } from './lib/taxRules';
import { canConfirm } from './lib/reviewChecks';
import { blankReceiptForm } from './lib/receiptCapture';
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
import { ReceiptsLedgerView } from './components/ReceiptsLedgerView';
import { MileageLogView } from './components/MileageLogView';
import { TaxSummaryAndExportView } from './components/TaxSummaryAndExportView';
import { BillingAndPlansView } from './components/BillingAndPlansView';
import { OfflineIndicator } from './components/PWAInstallButton';
import { HomeScreen } from './mobile/HomeScreen';
import { ReviewScreen, receiptToForm } from './mobile/ReviewScreen';
import { ReportScreen, type ReportSubView } from './mobile/ReportScreen';
import { MoreScreen, SettingsScreen, type MorePage, type TaxSettings } from './mobile/MoreScreen';
import { ReceiptSheet } from './mobile/ReceiptSheet';
import { CaptureTray } from './mobile/CaptureTray';
import { SignInScreen } from './mobile/SignInScreen';
import { useCaptureQueue, type PreparedPhoto } from './mobile/useCaptureQueue';
import { businessFoodStores } from './lib/groceries';
import { Wordmark } from './mobile/ui';

// How long a scanned receipt waits for its photo backup before being saved anyway.
// The backup keeps going, and the receipt is marked as backed up when it finishes.
const PHOTO_BACKUP_WAIT_MS = 5_000;
const wait = (ms: number) => new Promise<'still_running'>((resolve) => setTimeout(() => resolve('still_running'), ms));

type Tab = 'home' | 'check' | 'report' | 'more';

const MORE_TITLES: Record<MorePage, string> = {
  settings: 'Tax settings',
  mileage: 'Mileage log',
  receipts: 'All receipts',
  details: 'Charts and contractor tracker',
  billing: 'Plan',
};

interface BillingState {
  planTier: PlanTier;
  billingCycle: BillingCycle;
  subscriptionStatus: string;
  ocrScansThisMonth: number;
  ocrUsageMonth: string;
}

const FREE_BILLING: BillingState = {
  planTier: 'starter',
  billingCycle: 'monthly',
  subscriptionStatus: 'free',
  ocrScansThisMonth: 0,
  ocrUsageMonth: getCurrentUsageMonth(),
};

type SheetState =
  | { mode: 'closed' }
  | { mode: 'new'; initial: ReceiptFormValues }
  | { mode: 'edit'; receipt: Receipt; initial: ReceiptFormValues };

function KepThatApp() {
  const currentYear = new Date().getFullYear();

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingInProvider, setSigningInProvider] = useState<'google' | 'github' | null>(null);
  const [showLanding, setShowLanding] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileReady, setProfileReady] = useState(false);
  const [billing, setBilling] = useState<BillingState>(FREE_BILLING);

  const [allReceipts, setAllReceipts] = useState<Receipt[]>([]);
  const [allMileageLogs, setAllMileageLogs] = useState<MileageLogEntry[]>([]);
  const [receiptsLoading, setReceiptsLoading] = useState(true);

  const [tab, setTab] = useState<Tab>('home');
  const [reportSubView, setReportSubView] = useState<ReportSubView>('summary');
  const [morePage, setMorePage] = useState<MorePage | null>(null);
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [sheet, setSheet] = useState<SheetState>({ mode: 'closed' });
  const [trayOpen, setTrayOpen] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);

  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [landingBillingCycle, setLandingBillingCycle] = useState<BillingCycle>('monthly');
  const [isBusyPlanId, setIsBusyPlanId] = useState<PlanTier | null>(null);
  const [billingNotice, setBillingNotice] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch('/api/billing/config')
      .then((r) => (r.ok ? r.json() : { stripeConfigured: false }))
      .then((data: { stripeConfigured?: boolean }) => setStripeConfigured(Boolean(data?.stripeConfigured)))
      .catch(() => setStripeConfigured(false));
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setProfileReady(false);
        setBilling(FREE_BILLING);
        setAllReceipts([]);
        setAllMileageLogs([]);
        setReceiptsLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  /** Plan and scan count always come from the server (Stripe + server-counted scans). */
  const refreshBilling = useCallback(async (u: User) => {
    try {
      const idToken = await u.getIdToken();
      const resp = await fetch('/api/billing/sync-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as Partial<BillingState>;
      setBilling({
        planTier: data.planTier === 'business' || data.planTier === 'solo_pro' ? data.planTier : 'starter',
        billingCycle: data.billingCycle === 'annual' ? 'annual' : 'monthly',
        subscriptionStatus: data.subscriptionStatus || 'free',
        ocrScansThisMonth: Math.max(0, Number(data.ocrScansThisMonth) || 0),
        ocrUsageMonth: data.ocrUsageMonth || getCurrentUsageMonth(),
      });
    } catch {
      // Keep the free plan if the server can't be reached.
    }
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    const userRef = doc(db, 'users', user.uid);

    (async () => {
      try {
        const snap = await getDoc(userRef);
        if (cancelled) return;
        if (snap.exists()) {
          const existing = snap.data() as UserProfile;
          if (existing.country && existing.country !== 'US') {
            const resetUs = { country: 'US' as const, currency: 'USD', defaultTaxRate: 25 };
            await updateDoc(userRef, { ...resetUs, updatedAt: serverTimestamp() });
            if (!cancelled) setProfile({ ...existing, ...resetUs });
          } else {
            setProfile(existing);
          }
        } else {
          const initialProfile: UserProfile = {
            uid: user.uid,
            email: (user.email || `${user.uid}@users.noreply.github.com`).slice(0, 254),
            displayName: (user.displayName || 'Business Owner').slice(0, 120),
            businessName: '',
            country: 'US',
            defaultTaxRate: 25,
            currency: 'USD',
            seededSample: false,
            ocrScansThisMonth: 0,
            ocrUsageMonth: getCurrentUsageMonth(),
            vehicleDeductionMethod: 'unset',
            vehicleBusinessUsePercent: 100,
            homeOfficeBusinessUsePercent: 25,
          };
          await setDoc(userRef, { ...initialProfile, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
          if (cancelled) return;
          setProfile(initialProfile);
        }
        await refreshBilling(user);
        if (!cancelled) setProfileReady(true);
      } catch (err) {
        if (!cancelled) handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, refreshBilling]);

  // Returning from Stripe Checkout
  useEffect(() => {
    if (!authReady || !user || !profileReady) return;
    const params = new URLSearchParams(window.location.search);
    const billingStatus = params.get('billing');
    const sessionId = params.get('session_id');
    if (!billingStatus) return;
    window.history.replaceState({}, '', window.location.pathname);
    setShowLanding(false);
    setTab('more');
    setMorePage('billing');

    if (billingStatus === 'cancelled') {
      setBillingNotice({ type: 'info', message: 'Checkout was cancelled. Your plan did not change.' });
      return;
    }
    if (billingStatus === 'success' && sessionId) {
      (async () => {
        try {
          const token = await user.getIdToken();
          const resp = await fetch('/api/billing/verify-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ sessionId }),
          });
          const data = (await resp.json()) as { verified?: boolean; planTier?: PlanTier; error?: string };
          if (!resp.ok || !data.verified || !data.planTier) throw new Error(data.error || 'Could not confirm the payment.');
          await refreshBilling(user);
          setBillingNotice({ type: 'success', message: `Payment confirmed. ${getPlanById(data.planTier).name} is active.` });
        } catch (err) {
          setBillingNotice({ type: 'error', message: err instanceof Error ? err.message : 'Could not confirm the payment.' });
        }
      })();
    }
  }, [authReady, user, profileReady, refreshBilling]);

  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid || !profileReady) return;
    setReceiptsLoading(true);
    const rq = query(collection(db, 'users', uid, 'receipts'), orderBy('date', 'desc'), limit(1000));
    const mq = query(collection(db, 'users', uid, 'mileageLogs'), orderBy('date', 'desc'), limit(1000));
    const unsubReceipts = onSnapshot(
      rq,
      (snapshot) => {
        setAllReceipts(
          snapshot.docs.map((d) => {
            const raw = d.data() as Omit<Receipt, 'id'>;
            return { id: d.id, ...raw, category: normalizeTaxCategory(raw.category) };
          })
        );
        setReceiptsLoading(false);
      },
      (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/receipts`)
    );
    const unsubMileage = onSnapshot(
      mq,
      (snapshot) => setAllMileageLogs(snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MileageLogEntry, 'id'>) }))),
      () => undefined
    );
    return () => {
      unsubReceipts();
      unsubMileage();
    };
  }, [authReady, uid, profileReady]);

  // The plan shown everywhere comes from the server, never from the editable profile document.
  const effectiveProfile: UserProfile | null = useMemo(
    () =>
      profile
        ? {
            ...profile,
            country: 'US',
            planTier: billing.planTier,
            billingCycle: billing.billingCycle,
            subscriptionStatus: billing.subscriptionStatus,
            ocrScansThisMonth: billing.ocrScansThisMonth,
            ocrUsageMonth: billing.ocrUsageMonth,
          }
        : null,
    [profile, billing]
  );

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear, currentYear - 1, currentYear - 2]);
    for (const r of allReceipts) if (r.taxYear) years.add(r.taxYear);
    return Array.from(years).sort((a, b) => b - a);
  }, [allReceipts, currentYear]);

  const yearReceipts = useMemo(() => allReceipts.filter((r) => r.taxYear === selectedYear), [allReceipts, selectedYear]);
  const yearMileageLogs = useMemo(() => allMileageLogs.filter((m) => m.taxYear === selectedYear), [allMileageLogs, selectedYear]);
  const vehicleView = useMemo(
    () => applyVehicleMethod(yearReceipts, yearMileageLogs, profile?.vehicleDeductionMethod),
    [yearReceipts, yearMileageLogs, profile?.vehicleDeductionMethod]
  );
  const checkCount = useMemo(() => yearReceipts.filter((r) => r.status === 'needs_review').length, [yearReceipts]);

  const homeCurrency = profile?.currency || 'USD';
  const taxRate = profile?.defaultTaxRate ?? 25;
  const activePlan = getPlanById(billing.planTier);
  const scansUsed = billing.ocrUsageMonth === getCurrentUsageMonth() ? billing.ocrScansThisMonth : 0;
  const scansLeft = Math.max(0, activePlan.ocrLimitPerMonth - scansUsed);

  // ---------- Auth ----------
  const formatAuthError = (err: unknown, providerLabel: string): string | null => {
    const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
    const msg = err instanceof Error ? err.message : `Couldn’t sign in with ${providerLabel}.`;
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return null;
    if (code === 'auth/operation-not-allowed') return `${providerLabel} sign-in isn’t switched on in Firebase Authentication yet.`;
    if (code === 'auth/account-exists-with-different-credential')
      return 'That email already uses a different sign-in. Try Continue with Google.';
    if (code === 'auth/unauthorized-domain') return 'This web address isn’t in Firebase Authorized Domains yet.';
    if (code === 'auth/popup-blocked') return 'Your browser blocked the sign-in window. Allow pop-ups and try again.';
    return msg;
  };

  const signIn = async (provider: 'google' | 'github') => {
    setAuthError(null);
    setSigningInProvider(provider);
    try {
      await signInWithPopup(auth, provider === 'google' ? googleProvider : githubProvider);
      setShowLanding(false);
    } catch (err) {
      const formatted = formatAuthError(err, provider === 'google' ? 'Google' : 'GitHub');
      if (formatted) setAuthError(formatted);
    } finally {
      setSigningInProvider(null);
    }
  };

  // ---------- Receipts ----------
  /** Starts saving and backing up a scanned photo straight away, while the AI is still reading it. */
  const prepareReceiptPhoto = useCallback(
    (imageDataUrl: string): PreparedPhoto => {
      if (!user) return { receiptId: '', local: Promise.resolve(), backup: Promise.resolve(null) };
      const receiptId = doc(collection(db, 'users', user.uid, 'receipts')).id;
      return {
        receiptId,
        local: saveLocalReceiptImage(receiptId, imageDataUrl),
        backup: uploadReceiptImageToCloud(user.uid, receiptId, imageDataUrl).catch((uploadErr: unknown) => {
          // Saved on the phone; the receipt shows "Not backed up" with a retry button.
          console.warn('Receipt photo backup failed; kept on this device:', uploadErr);
          return null;
        }),
      };
    },
    [user]
  );

  const handleSaveReceipt = useCallback(
    async (form: ReceiptFormValues, localImageDataUrl: string | null, prepared?: PreparedPhoto) => {
      if (!user) return;
      const newDocRef = prepared?.receiptId
        ? doc(db, 'users', user.uid, 'receipts', prepared.receiptId)
        : doc(collection(db, 'users', user.uid, 'receipts'));
      let cloudImageUrl = '';
      let cloudImagePath = '';
      let cloudImageSynced = false;
      let backupStillRunning: PreparedPhoto['backup'] | null = null;
      if (localImageDataUrl && prepared) {
        // The backup started when the photo was taken, so it has usually finished by now.
        await prepared.local;
        const result = await Promise.race([prepared.backup, wait(PHOTO_BACKUP_WAIT_MS)]);
        if (result === 'still_running') {
          backupStillRunning = prepared.backup;
        } else if (result) {
          cloudImageUrl = result.url;
          cloudImagePath = result.path;
          cloudImageSynced = true;
        }
      } else if (localImageDataUrl) {
        await saveLocalReceiptImage(newDocRef.id, localImageDataUrl);
        try {
          const uploaded = await uploadReceiptImageToCloud(user.uid, newDocRef.id, localImageDataUrl);
          cloudImageUrl = uploaded.url;
          cloudImagePath = uploaded.path;
          cloudImageSynced = true;
        } catch (uploadErr) {
          // Saved on the phone; the receipt shows "Not backed up" with a retry button.
          console.warn('Receipt photo backup failed; kept on this device:', uploadErr);
        }
      }
      const sanitized = sanitizeReceiptPayload(
        user.uid,
        {
          ...form,
          hasLocalImage: Boolean(localImageDataUrl) || form.hasLocalImage,
          cloudImageUrl: cloudImageUrl || form.cloudImageUrl,
          cloudImagePath: cloudImagePath || form.cloudImagePath,
          cloudImageSynced: cloudImageSynced || Boolean(form.cloudImageSynced),
        },
        profile?.country
      );
      try {
        await setDoc(newDocRef, { ...sanitized, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        setSelectedYear(sanitized.taxYear);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${user.uid}/receipts/${newDocRef.id}`);
      }
      if (backupStillRunning) {
        // Slow connection: the receipt is already saved, so finish the backup in the background.
        void backupStillRunning.then(async (uploaded) => {
          if (!uploaded) return;
          try {
            await updateDoc(newDocRef, {
              cloudImageUrl: uploaded.url,
              cloudImagePath: uploaded.path,
              cloudImageSynced: true,
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
            // The receipt was deleted before its photo finished uploading, so remove the photo too.
            if (code === 'not-found') await deleteReceiptImageFromCloud(uploaded.path);
            else console.warn('Could not mark the receipt photo as backed up:', err);
          }
        });
      }
    },
    [user, profile?.country]
  );

  const handleUpdateReceipt = async (receiptId: string, form: ReceiptFormValues) => {
    if (!user) return;
    const sanitized = sanitizeReceiptPayload(user.uid, form, profile?.country);
    try {
      await updateDoc(doc(db, 'users', user.uid, 'receipts', receiptId), { ...sanitized, updatedAt: serverTimestamp() });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}/receipts/${receiptId}`);
    }
  };

  /** Hotel split: the original receipt becomes the first part; the rest are added with the same photo. */
  const handleSaveSplit = async (forms: ReceiptFormValues[], original?: Receipt) => {
    if (!user || forms.length === 0) return;
    const colRef = collection(db, 'users', user.uid, 'receipts');
    const batch = writeBatch(db);
    const photo = original
      ? {
          hasLocalImage: original.hasLocalImage,
          cloudImageUrl: original.cloudImageUrl,
          cloudImagePath: original.cloudImagePath,
          cloudImageSynced: original.cloudImageSynced,
        }
      : {};
    forms.forEach((form, index) => {
      const sanitized = sanitizeReceiptPayload(user.uid, { ...form, ...photo }, profile?.country);
      if (index === 0 && original) {
        batch.update(doc(db, 'users', user.uid, 'receipts', original.id), { ...sanitized, updatedAt: serverTimestamp() });
      } else {
        batch.set(doc(colRef), { ...sanitized, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
    });
    await batch.commit();
  };

  const handleRetryCloudUpload = async (receipt: Receipt) => {
    if (!user) return;
    const localData = await getLocalReceiptImage(receipt.id);
    if (!localData) throw new Error('The photo isn’t on this phone any more. It was taken on another device.');
    const uploaded = await uploadReceiptImageToCloud(user.uid, receipt.id, localData);
    await updateDoc(doc(db, 'users', user.uid, 'receipts', receipt.id), {
      cloudImageUrl: uploaded.url,
      cloudImagePath: uploaded.path,
      cloudImageSynced: true,
      updatedAt: serverTimestamp(),
    });
    setSheet((prev) =>
      prev.mode === 'edit' && prev.receipt.id === receipt.id
        ? { ...prev, receipt: { ...prev.receipt, cloudImageUrl: uploaded.url, cloudImagePath: uploaded.path, cloudImageSynced: true } }
        : prev
    );
  };

  const handleDeleteReceipt = async (receiptId: string) => {
    if (!user) return;
    const target = allReceipts.find((r) => r.id === receiptId);
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'receipts', receiptId));
      await deleteLocalReceiptImage(receiptId);
      if (target?.cloudImagePath) await deleteReceiptImageFromCloud(target.cloudImagePath);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${user.uid}/receipts/${receiptId}`);
    }
  };

  /** Opening a receipt always edits the stored version, not the vehicle-adjusted copy. */
  const openReceipt = (r: Receipt) => {
    const stored = allReceipts.find((x) => x.id === r.id) ?? r;
    setSheet({ mode: 'edit', receipt: stored, initial: receiptToForm(stored) });
  };

  const quickVerify = async (r: Receipt) => {
    const stored = allReceipts.find((x) => x.id === r.id) ?? r;
    if (canConfirm(stored, profile?.country)) {
      await handleUpdateReceipt(stored.id, { ...receiptToForm(stored), status: 'verified' });
    } else {
      openReceipt(stored);
    }
  };

  // ---------- Profile ----------
  const handleSaveSettings = async (s: TaxSettings) => {
    if (!user) return;
    const updates = {
      businessName: s.businessName.trim().slice(0, 120),
      country: 'US' as const,
      defaultTaxRate: s.defaultTaxRate,
      currency: s.currency,
      homeOfficeBusinessUsePercent: s.homeOfficeBusinessUsePercent,
      vehicleDeductionMethod: s.vehicleDeductionMethod,
      vehicleBusinessUsePercent: s.vehicleBusinessUsePercent,
    };
    try {
      await updateDoc(doc(db, 'users', user.uid), { ...updates, updatedAt: serverTimestamp() });
      setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
    }
  };

  const handleUpdateProfileBasics = async (updates: {
    businessName: string;
    defaultTaxRate: number;
    currency: string;
  }) => {
    if (!profile) return;
    await handleSaveSettings({
      ...updates,
      country: 'US',
      homeOfficeBusinessUsePercent: profile.homeOfficeBusinessUsePercent ?? 25,
      vehicleDeductionMethod: profile.vehicleDeductionMethod || 'unset',
      vehicleBusinessUsePercent: profile.vehicleBusinessUsePercent ?? 100,
    });
  };

  const handleSaveVehicleMethod = async (method: VehicleDeductionMethod, businessUsePercent = 100) => {
    if (!user) return;
    await updateDoc(doc(db, 'users', user.uid), {
      vehicleDeductionMethod: method,
      vehicleBusinessUsePercent: businessUsePercent,
      updatedAt: serverTimestamp(),
    });
    setProfile((prev) => (prev ? { ...prev, vehicleDeductionMethod: method, vehicleBusinessUsePercent: businessUsePercent } : prev));
  };

  const handleAddMileageLog = async (form: MileageLogFormValues) => {
    if (!user) return;
    const ref = doc(collection(db, 'users', user.uid, 'mileageLogs'));
    await setDoc(ref, {
      ...sanitizeMileageLogPayload(user.uid, form, profile?.country),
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
    try {
      const batch = writeBatch(db);
      for (const sample of buildSampleReceipts(selectedYear)) {
        batch.set(doc(collection(db, 'users', user.uid, 'receipts')), {
          ...sanitizeReceiptPayload(user.uid, { ...sample, isSample: true }, profile?.country),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const mile of buildSampleMileageLogs(selectedYear)) {
        batch.set(doc(collection(db, 'users', user.uid, 'mileageLogs')), {
          ...sanitizeMileageLogPayload(user.uid, { ...mile, isSample: true }, profile?.country),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.update(doc(db, 'users', user.uid), { seededSample: true, updatedAt: serverTimestamp() });
      await batch.commit();
      setProfile((prev) => (prev ? { ...prev, seededSample: true } : prev));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/receipts`);
    } finally {
      setIsSeeding(false);
    }
  };

  const handleClearSampleData = async () => {
    if (!user) return;
    const batch = writeBatch(db);
    for (const r of allReceipts) if (r.isSample) batch.delete(doc(db, 'users', user.uid, 'receipts', r.id));
    for (const m of allMileageLogs) if (m.isSample) batch.delete(doc(db, 'users', user.uid, 'mileageLogs', m.id));
    batch.update(doc(db, 'users', user.uid), { seededSample: false, updatedAt: serverTimestamp() });
    await batch.commit();
    setProfile((prev) => (prev ? { ...prev, seededSample: false } : prev));
  };

  // ---------- Billing ----------
  const handleSelectPlan = async (plan: KepThatPlan, cycle: BillingCycle) => {
    if (!user) {
      await signIn('google');
      return;
    }
    setBillingNotice(null);
    if (plan.id === billing.planTier) {
      setBillingNotice({ type: 'info', message: `You’re already on ${plan.name}.` });
      return;
    }
    if (plan.id === 'starter') {
      setBillingNotice({
        type: 'info',
        message: 'To move back to Starter, cancel your subscription from the Stripe receipt email. Your receipts stay.',
      });
      return;
    }
    if (!stripeConfigured) {
      setBillingNotice({ type: 'info', message: 'Paid plans open once card payments are switched on for KepThat.' });
      return;
    }
    setIsBusyPlanId(plan.id);
    try {
      const idToken = await user.getIdToken();
      const resp = await fetch('/api/billing/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ planTier: plan.id, billingCycle: cycle }),
      });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) throw new Error(data.error || 'Could not open checkout.');
      window.location.assign(data.url);
    } catch (err) {
      setBillingNotice({ type: 'error', message: err instanceof Error ? err.message : 'Could not open checkout.' });
    } finally {
      setIsBusyPlanId(null);
    }
  };

  // ---------- Capture ----------
  // Stores whose groceries this person has marked as business food; later receipts from them follow.
  const foodStores = useMemo(() => businessFoodStores(allReceipts), [allReceipts]);
  const queue = useCaptureQueue({
    profile,
    homeCurrency,
    scansLeft,
    foodStores,
    preparePhoto: prepareReceiptPhoto,
    saveReceipt: handleSaveReceipt,
    onScanCounted: (count) =>
      setBilling((prev) => ({ ...prev, ocrScansThisMonth: Math.max(prev.ocrScansThisMonth, count), ocrUsageMonth: getCurrentUsageMonth() })),
  });

  const openCamera = () => cameraInputRef.current?.click();
  const startScan = () => {
    setTrayOpen(true);
    if (queue.items.length === 0) openCamera();
  };

  const goTab = (next: Tab) => {
    setTab(next);
    setMorePage(null);
    window.scrollTo({ top: 0 });
  };

  // ---------- Render ----------
  if (!authReady) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-paper">
        <Wordmark />
      </div>
    );
  }

  if (!user || showLanding) {
    return (
      <>
        <SignInScreen
          signedIn={Boolean(user)}
          signingIn={signingInProvider}
          authError={authError}
          billingCycle={landingBillingCycle}
          currentPlanTier={user ? billing.planTier : undefined}
          isBusyPlanId={isBusyPlanId}
          stripeConfigured={stripeConfigured}
          onGoogle={() => void signIn('google')}
          onGitHub={() => void signIn('github')}
          onOpenApp={() => setShowLanding(false)}
          onChangeBillingCycle={setLandingBillingCycle}
          onSelectPlan={(plan) => void handleSelectPlan(plan, landingBillingCycle)}
        />
        <OfflineIndicator />
      </>
    );
  }

  const sheetReceipt = sheet.mode === 'edit' ? sheet.receipt : null;
  const wideScreen = Boolean(morePage) || tab === 'report';

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className={`${wideScreen ? 'max-w-xl md:max-w-3xl' : 'max-w-xl'} mx-auto px-4 sm:px-6 pb-[calc(96px+env(safe-area-inset-bottom))] transition-[max-width] duration-200`}>
        {morePage ? (
          <>
            <header className="safe-top sticky top-0 z-20 bg-paper/95 backdrop-blur -mx-4 px-2 sm:-mx-6 sm:px-4 h-14 flex items-center gap-1">
              <button type="button" onClick={() => setMorePage(null)} aria-label="Back" className="w-11 h-11 rounded-full flex items-center justify-center">
                <ArrowLeft className="w-5 h-5" />
              </button>
              <h1 className="text-[18px] font-bold">{MORE_TITLES[morePage]}</h1>
            </header>
            <div className="legacy-view pt-2">
              {morePage === 'settings' && <SettingsScreen profile={profile} onSave={handleSaveSettings} />}
              {morePage === 'receipts' && (
                <ReceiptsLedgerView
                  year={selectedYear}
                  country={profile?.country}
                  currency={homeCurrency}
                  receipts={vehicleView.receipts}
                  selectedMonth={selectedMonth}
                  onSelectMonth={setSelectedMonth}
                  onSelectReceipt={openReceipt}
                  onQuickVerify={quickVerify}
                  onOpenScanModal={startScan}
                />
              )}
              {morePage === 'mileage' && (
                <MileageLogView
                  year={selectedYear}
                  currency={homeCurrency}
                  country={profile?.country}
                  vehicleDeductionMethod={profile?.vehicleDeductionMethod || 'unset'}
                  defaultBusinessUsePercent={profile?.vehicleBusinessUsePercent ?? 100}
                  mileageLogs={yearMileageLogs}
                  onSaveVehicleMethod={handleSaveVehicleMethod}
                  onAddMileageLog={handleAddMileageLog}
                  onDeleteMileageLog={handleDeleteMileageLog}
                />
              )}
              {morePage === 'details' && (
                <TaxSummaryAndExportView
                  mode="tax-summary"
                  year={selectedYear}
                  receipts={yearReceipts}
                  mileageLogs={yearMileageLogs}
                  profile={effectiveProfile}
                  onUpdateProfile={handleUpdateProfileBasics}
                  onOpenInbox={() => goTab('check')}
                  showExports={false}
                  showPreferences={false}
                />
              )}
              {morePage === 'billing' && (
                <BillingAndPlansView
                  profile={effectiveProfile}
                  stripeConfigured={stripeConfigured}
                  billingNotice={billingNotice}
                  isBusyPlanId={isBusyPlanId}
                  onSelectPlan={handleSelectPlan}
                  onDismissNotice={() => setBillingNotice(null)}
                />
              )}
            </div>
          </>
        ) : (
          <>
            {tab === 'home' && (
              <header className="safe-top h-14 flex items-center justify-between">
                <button type="button" onClick={() => setShowLanding(true)} className="min-h-[44px] flex items-center" aria-label="KepThat home page">
                  <Wordmark />
                </button>
                <button
                  type="button"
                  onClick={() => goTab('more')}
                  className="min-h-[44px] px-3.5 rounded-full bg-slip border border-rule text-[15px] font-semibold figures"
                  aria-label={`Tax year ${selectedYear}. Change year`}
                >
                  {selectedYear}
                </button>
              </header>
            )}
            {tab !== 'home' && <div className="safe-top" />}

            {tab === 'home' && (
              <HomeScreen
                year={selectedYear}
                receipts={vehicleView.receipts}
                countedMileageLogs={vehicleView.countedMileageLogs}
                taxRatePercent={taxRate}
                currency={homeCurrency}
                isLoading={receiptsLoading}
                seededSample={Boolean(profile?.seededSample)}
                isSeeding={isSeeding}
                onOpenReview={() => goTab('check')}
                onOpenReceipt={openReceipt}
                onOpenAll={() => {
                  setTab('more');
                  setMorePage('receipts');
                }}
                onOpenAnalysis={() => {
                  setReportSubView('analysis');
                  goTab('report');
                }}
                onScan={startScan}
                onSeedSamples={() => void handleSeedSampleReceipts()}
                onClearSamples={() => void handleClearSampleData()}
              />
            )}
            {tab === 'check' && (
              <ReviewScreen
                receipts={yearReceipts}
                allReceipts={allReceipts}
                profile={effectiveProfile}
                homeCurrency={homeCurrency}
                onConfirm={(r, form) => handleUpdateReceipt(r.id, form)}
                onEdit={openReceipt}
                onScan={startScan}
              />
            )}
            {tab === 'report' && (
              <ReportScreen
                year={selectedYear}
                years={availableYears}
                onChangeYear={(y) => {
                  setSelectedYear(y);
                  setSelectedMonth(null);
                }}
                receipts={yearReceipts}
                mileageLogs={yearMileageLogs}
                profile={effectiveProfile}
                planTier={billing.planTier}
                initialSubView={reportSubView}
                onSubViewChange={setReportSubView}
                onOpenReview={() => goTab('check')}
                onOpenPlans={() => {
                  setTab('more');
                  setMorePage('billing');
                }}
                onOpenDetails={() => {
                  setTab('more');
                  setMorePage('details');
                }}
                onOpenMileage={() => {
                  setTab('more');
                  setMorePage('mileage');
                }}
                onOpenSettings={() => {
                  setTab('more');
                  setMorePage('settings');
                }}
              />
            )}
            {tab === 'more' && (
              <MoreScreen
                email={user.email || profile?.email || ''}
                name={profile?.businessName || user.displayName || ''}
                plan={activePlan}
                scansUsed={scansUsed}
                year={selectedYear}
                years={availableYears}
                onChangeYear={(y) => {
                  setSelectedYear(y);
                  setSelectedMonth(null);
                }}
                onOpen={setMorePage}
                onSignOut={() => void signOut(auth)}
              />
            )}
          </>
        )}
      </div>

      {queue.busy && !trayOpen && (
        <button
          type="button"
          onClick={() => setTrayOpen(true)}
          className="fixed z-30 left-1/2 -translate-x-1/2 bottom-[calc(92px+env(safe-area-inset-bottom))] min-h-[40px] px-4 rounded-full bg-ink text-white text-[14px] font-semibold shadow-lg flex items-center gap-2"
        >
          <span className="w-2 h-2 rounded-full bg-hi animate-pulse" aria-hidden="true" />
          Reading {queue.items.filter((i) => i.status === 'queued' || i.status === 'reading').length} receipt(s)
        </button>
      )}

      <TabBar tab={morePage ? 'more' : tab} checkCount={checkCount} onTab={goTab} onScan={startScan} />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) queue.addFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) queue.addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <CaptureTray
        open={trayOpen}
        items={queue.items}
        currency={homeCurrency}
        scansLeft={scansLeft}
        onTakeAnother={openCamera}
        onPickPhotos={() => libraryInputRef.current?.click()}
        onTypeIt={() => {
          setTrayOpen(false);
          setSheet({ mode: 'new', initial: blankReceiptForm(profile, homeCurrency) });
        }}
        onReview={() => {
          setTrayOpen(false);
          queue.clearFinished();
          goTab('check');
        }}
        onClose={() => {
          setTrayOpen(false);
          queue.clearFinished();
        }}
      />

      <ReceiptSheet
        open={sheet.mode !== 'closed'}
        receipt={sheetReceipt}
        initial={sheet.mode === 'closed' ? blankReceiptForm(profile, homeCurrency) : sheet.initial}
        profile={profile}
        homeCurrency={homeCurrency}
        existingReceipts={allReceipts}
        hasMileageLogs={allMileageLogs.some((m) => !m.isSample)}
        onClose={() => setSheet({ mode: 'closed' })}
        onSave={(form) => (sheetReceipt ? handleUpdateReceipt(sheetReceipt.id, form) : handleSaveReceipt(form, null))}
        onSaveSplit={(forms) => handleSaveSplit(forms, sheetReceipt ?? undefined)}
        onDelete={handleDeleteReceipt}
        onRetryUpload={handleRetryCloudUpload}
      />

      <OfflineIndicator />
    </div>
  );
}

export function TabBar({ tab, checkCount, onTab, onScan }: { tab: Tab; checkCount: number; onTab: (t: Tab) => void; onScan: () => void }) {
  const item = (id: Tab, label: string, Icon: typeof Home, badge?: number) => {
    const active = tab === id;
    return (
      <button
        type="button"
        onClick={() => onTab(id)}
        aria-current={active ? 'page' : undefined}
        className={`relative flex flex-col items-center justify-center gap-1 min-h-[56px] text-[12px] font-semibold ${active ? 'text-ink' : 'text-muted'}`}
      >
        <span className="relative">
          <Icon className="w-[22px] h-[22px]" strokeWidth={active ? 2.4 : 1.9} />
          {badge ? (
            <span className="absolute -top-1.5 -right-3 min-w-[20px] h-5 px-1 rounded-full bg-hi text-ink text-[11px] font-bold flex items-center justify-center figures">
              {badge > 99 ? '99+' : badge}
            </span>
          ) : null}
        </span>
        {label}
      </button>
    );
  };
  return (
    <nav aria-label="Main" className="fixed bottom-0 inset-x-0 z-40 bg-slip/95 backdrop-blur border-t border-rule safe-bottom no-print">
      <div className="max-w-xl mx-auto grid grid-cols-5 items-end px-1">
        {item('home', 'Home', Home)}
        {item('check', 'Check', ClipboardCheck, checkCount)}
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onScan}
            aria-label="Scan receipts"
            className="-mt-7 mb-1.5 w-[70px] h-[70px] rounded-full bg-carbon text-white flex flex-col items-center justify-center gap-0.5 shadow-[0_10px_24px_-8px_rgba(44,52,201,0.7)] ring-[5px] ring-paper active:scale-95 transition-transform"
          >
            <ScanLine className="w-7 h-7" strokeWidth={2.2} />
            <span className="text-[11px] font-bold">Scan</span>
          </button>
        </div>
        {item('report', 'Report', FileText)}
        {item('more', 'More', Menu)}
      </div>
    </nav>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <KepThatApp />
    </ErrorBoundary>
  );
}
