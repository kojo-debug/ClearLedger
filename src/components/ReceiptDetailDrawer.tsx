import { useEffect, useState, type FormEvent } from 'react';
import { X, Trash2, Loader2, Image as ImageIcon } from 'lucide-react';
import {
  CATEGORY_META,
  TAX_CATEGORIES,
  type Receipt,
  type ReceiptFormValues,
  type ReceiptStatus,
  type TaxCategory,
} from '../types/receipt';
import { getCategoryVisual } from '../lib/categoryStyles';
import { getLocalReceiptImage } from '../lib/localImageStore';
import { formatCurrency } from '../lib/exportReports';
import { ExtractedReceiptPreview } from './ExtractedReceiptPreview';

interface ReceiptDetailDrawerProps {
  receipt: Receipt | null;
  onClose: () => void;
  onUpdateReceipt: (receiptId: string, form: ReceiptFormValues) => Promise<void>;
  onDeleteReceipt: (receiptId: string) => Promise<void>;
}

export function ReceiptDetailDrawer({
  receipt,
  onClose,
  onUpdateReceipt,
  onDeleteReceipt,
}: ReceiptDetailDrawerProps) {
  const [vendor, setVendor] = useState('');
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState('0');
  const [taxAmount, setTaxAmount] = useState('0');
  const [currency, setCurrency] = useState('USD');
  const [category, setCategory] = useState<TaxCategory>('Office Supplies');
  const [deductiblePercent, setDeductiblePercent] = useState('100');
  const [status, setStatus] = useState<ReceiptStatus>('verified');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [receiptNumber, setReceiptNumber] = useState('');
  const [lineItemsSummary, setLineItemsSummary] = useState('');
  const [notes, setNotes] = useState('');

  const [localImage, setLocalImage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!receipt) return;
    setVendor(receipt.vendor);
    setDate(receipt.date);
    setAmount(String(receipt.amount));
    setTaxAmount(String(receipt.taxAmount));
    setCurrency(receipt.currency);
    setCategory(receipt.category);
    setDeductiblePercent(String(receipt.deductiblePercent));
    setStatus(receipt.status);
    setPaymentMethod(receipt.paymentMethod);
    setReceiptNumber(receipt.receiptNumber);
    setLineItemsSummary(receipt.lineItemsSummary);
    setNotes(receipt.notes);
    setConfirmDelete(false);
    setErrorMsg(null);
    setLocalImage(null);

    if (receipt.hasLocalImage) {
      void getLocalReceiptImage(receipt.id).then((img) => setLocalImage(img));
    }
  }, [receipt]);

  if (!receipt) return null;

  const categoryVisual = getCategoryVisual(category);
  const CategoryIcon = categoryVisual.icon;

  const handleCategoryChange = (nextCategory: TaxCategory) => {
    setCategory(nextCategory);
    if (status !== 'non_deductible') {
      setDeductiblePercent(String(CATEGORY_META[nextCategory].defaultDeductiblePercent));
    }
  };

  const handleStatusChange = (nextStatus: ReceiptStatus) => {
    setStatus(nextStatus);
    if (nextStatus === 'non_deductible') {
      setDeductiblePercent('0');
    } else if (deductiblePercent === '0') {
      setDeductiblePercent(String(CATEGORY_META[category].defaultDeductiblePercent));
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await onUpdateReceipt(receipt.id, {
        vendor,
        date,
        amount: Number(amount) || 0,
        taxAmount: Number(taxAmount) || 0,
        currency,
        category,
        deductiblePercent: Number(deductiblePercent) || 0,
        status,
        paymentMethod,
        receiptNumber,
        notes,
        lineItemsSummary,
        ocrConfidence: receipt.ocrConfidence,
        hasLocalImage: receipt.hasLocalImage,
      });
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update receipt.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    setErrorMsg(null);
    try {
      await onDeleteReceipt(receipt.id);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete receipt.');
    } finally {
      setIsDeleting(false);
    }
  };

  const calculatedDeductible =
    ((Number(amount) || 0) * (status === 'non_deductible' ? 0 : Number(deductiblePercent) || 0)) /
    100;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-receipt-title"
    >
      <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg ${categoryVisual.iconBg} ${categoryVisual.iconText} border ${categoryVisual.borderTint} flex items-center justify-center shrink-0`}
            >
              <CategoryIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="drawer-receipt-title" className="text-base font-semibold text-slate-900 truncate">
                {receipt.vendor}
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                <span className="font-mono tabular-nums">{receipt.date}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${categoryVisual.accentText}`}>
                  {CATEGORY_META[category]?.taxLineCode}
                </span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">
                  {receipt.ocrConfidence === 'manual' ? 'Manual Entry' : `OCR (${receipt.ocrConfidence})`}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 space-y-5">
          {localImage ? (
            <div className="border border-slate-200 rounded-lg bg-slate-50 p-3 flex justify-center">
              <img
                src={localImage}
                alt={`Receipt from ${receipt.vendor}`}
                className="max-h-60 object-contain rounded"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : receipt.hasLocalImage ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5">
              <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
              <span>Original receipt photo was stored locally on the browser used during upload.</span>
            </div>
          ) : null}

          <ExtractedReceiptPreview
            vendor={vendor}
            date={date}
            amount={Number(amount) || 0}
            taxAmount={Number(taxAmount) || 0}
            currency={currency || 'USD'}
            category={category}
            deductiblePercent={Number(deductiblePercent) || 0}
            status={status}
            paymentMethod={paymentMethod}
            receiptNumber={receiptNumber}
            lineItemsSummary={lineItemsSummary}
            notes={notes}
            ocrConfidence={receipt.ocrConfidence}
          />

          {errorMsg && (
            <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="edit-vendor" className="block text-xs font-medium text-slate-700 mb-1">
                Vendor Name
              </label>
              <input
                id="edit-vendor"
                type="text"
                required
                maxLength={140}
                value={vendor}
                onChange={(e) => setVendor(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-date" className="block text-xs font-medium text-slate-700 mb-1">
                Date
              </label>
              <input
                id="edit-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-status" className="block text-xs font-medium text-slate-700 mb-1">
                Status
              </label>
              <select
                id="edit-status"
                value={status}
                onChange={(e) => handleStatusChange(e.target.value as ReceiptStatus)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                <option value="verified">Verified Deductible</option>
                <option value="needs_review">Needs Review</option>
                <option value="non_deductible">Non-Deductible</option>
              </select>
            </div>

            <div>
              <label htmlFor="edit-amount" className="block text-xs font-medium text-slate-700 mb-1">
                Total Amount ({currency})
              </label>
              <input
                id="edit-amount"
                type="number"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-tax" className="block text-xs font-medium text-slate-700 mb-1">
                Sales Tax ({currency})
              </label>
              <input
                id="edit-tax"
                type="number"
                step="0.01"
                min="0"
                value={taxAmount}
                onChange={(e) => setTaxAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-category" className="block text-xs font-medium text-slate-700 mb-1">
                Tax Category
              </label>
              <select
                id="edit-category"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as TaxCategory)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              >
                {TAX_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="edit-deductible" className="block text-xs font-medium text-slate-700 mb-1">
                Deductible %
              </label>
              <input
                id="edit-deductible"
                type="number"
                min="0"
                max="100"
                step="1"
                value={deductiblePercent}
                onChange={(e) => setDeductiblePercent(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-payment" className="block text-xs font-medium text-slate-700 mb-1">
                Payment Method
              </label>
              <input
                id="edit-payment"
                type="text"
                maxLength={50}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div>
              <label htmlFor="edit-ref" className="block text-xs font-medium text-slate-700 mb-1">
                Receipt / Invoice #
              </label>
              <input
                id="edit-ref"
                type="text"
                maxLength={60}
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="edit-items" className="block text-xs font-medium text-slate-700 mb-1">
                Line Items Summary
              </label>
              <input
                id="edit-items"
                type="text"
                maxLength={400}
                value={lineItemsSummary}
                onChange={(e) => setLineItemsSummary(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="edit-notes" className="block text-xs font-medium text-slate-700 mb-1">
                Business Notes
              </label>
              <textarea
                id="edit-notes"
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>Calculated Deductible Amount</span>
            <span className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
              {formatCurrency(calculatedDeductible, currency)}
            </span>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Delete Receipt
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-2.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Changes
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
