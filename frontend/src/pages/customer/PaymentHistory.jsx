import { useEffect, useState } from "react";
import { Link } from "react-router";
import {
  FiCreditCard,
  FiCheckCircle,
  FiXCircle,
  FiAlertCircle,
  FiFileText,
  FiPrinter,
  FiX,
  FiArrowLeft,
} from "react-icons/fi";

const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

const formatCurrency = (amount, currency = "INR") =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount || 0);

const formatDateTime = (dateStr) => {
  if (!dateStr) return "N/A";
  return new Date(dateStr).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getPaymentBadge = (status) => {
  switch (status) {
    case "paid":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
          <FiCheckCircle className="size-3.5" /> Paid
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
          <FiXCircle className="size-3.5" /> Failed
        </span>
      );
    case "dismissed":
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
          <FiAlertCircle className="size-3.5" /> Cancelled
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
          <FiAlertCircle className="size-3.5" /> Pending
        </span>
      );
  }
};

export default function PaymentHistory() {
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);

  const fetchPayments = async () => {
    try {
      setLoading(true);
      setError("");
      const res = await fetch(`${API_BASE_URL}/api/payments/my-payments`, {
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Failed to load payment history.");
      }
      setPayments(data.payments || []);
    } catch (err) {
      setError(err.message || "Unable to fetch payment history.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, []);

  const handleViewReceipt = async (paymentId) => {
    try {
      setReceiptLoading(true);
      const res = await fetch(
        `${API_BASE_URL}/api/payments/${paymentId}/receipt`,
        { credentials: "include" }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || "Unable to load receipt.");
      }
      setSelectedReceipt(data.receipt);
    } catch (err) {
      setError(err.message || "Unable to load payment receipt.");
    } finally {
      setReceiptLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <Link
            to="/customer/bookings"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline mb-2"
          >
            <FiArrowLeft className="size-3.5" /> Back to My Bookings
          </Link>
          <h1 className="text-2xl font-bold text-text-primary">
            Payment History & Receipts
          </h1>
          <p className="text-sm text-text-secondary mt-1">
            View your Razorpay transactions and download booking receipts.
          </p>
        </div>
      </div>

      {loading && (
        <div className="py-20 text-center">
          <div className="mx-auto size-10 animate-spin rounded-full border-4 border-border border-t-primary mb-3" />
          <p className="text-sm text-text-secondary">
            Loading payment history...
          </p>
        </div>
      )}

      {!loading && error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-center text-rose-800">
          <p className="font-semibold text-sm">{error}</p>
          <button
            type="button"
            onClick={fetchPayments}
            className="mt-3 px-4 py-2 bg-rose-600 text-white text-xs font-medium rounded-lg hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && payments.length === 0 && (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-12 text-center">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-slate-100 text-text-secondary mb-4">
            <FiCreditCard className="size-6" />
          </div>
          <h2 className="text-lg font-semibold text-text-primary">
            No payments recorded yet
          </h2>
          <p className="mt-1 text-sm text-text-secondary max-w-sm mx-auto">
            Your online Razorpay transactions and receipts will appear here once
            you complete a booking payment.
          </p>
          <Link
            to="/workspaces"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-hover transition"
          >
            Explore Workspaces
          </Link>
        </div>
      )}

      {!loading && !error && payments.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-border text-xs uppercase text-text-secondary">
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Workspace & Booking</th>
                  <th className="px-5 py-3.5 font-semibold">Transaction IDs</th>
                  <th className="px-5 py-3.5 font-semibold">Method</th>
                  <th className="px-5 py-3.5 font-semibold">Date</th>
                  <th className="px-5 py-3.5 font-semibold">Amount</th>
                  <th className="px-5 py-3.5 font-semibold">Status</th>
                  <th className="px-5 py-3.5 font-semibold text-right">Receipt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((payment) => (
                  <tr key={payment._id} className="hover:bg-slate-50/50">
                    <td className="px-5 py-4">
                      <p className="font-semibold text-text-primary">
                        {payment.workspace?.name || "Workspace"}
                      </p>
                      <p className="text-xs font-mono text-text-secondary">
                        #{payment.booking?.bookingReference || payment.receipt}
                      </p>
                    </td>
                    <td className="px-5 py-4 text-xs font-mono text-text-secondary">
                      <div>Order: {payment.razorpayOrderId}</div>
                      {payment.razorpayPaymentId && (
                        <div>Pay: {payment.razorpayPaymentId}</div>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs capitalize text-text-primary">
                      {payment.method || "Razorpay"}
                      {payment.methodDetails?.vpa && (
                        <div className="text-[11px] text-text-secondary">
                          {payment.methodDetails.vpa}
                        </div>
                      )}
                      {payment.methodDetails?.cardLast4 && (
                        <div className="text-[11px] text-text-secondary">
                          •••• {payment.methodDetails.cardLast4}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 text-xs text-text-secondary">
                      {formatDateTime(payment.paidAt || payment.createdAt)}
                    </td>
                    <td className="px-5 py-4 font-bold text-text-primary">
                      {formatCurrency(payment.amount, payment.currency)}
                    </td>
                    <td className="px-5 py-4">{getPaymentBadge(payment.status)}</td>
                    <td className="px-5 py-4 text-right">
                      <button
                        type="button"
                        disabled={receiptLoading}
                        onClick={() => handleViewReceipt(payment._id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:bg-slate-100 transition disabled:opacity-50"
                      >
                        <FiFileText className="size-3.5 text-primary" />
                        Receipt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Receipt Modal */}
      {selectedReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-xl border border-border space-y-5">
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-primary">
                  NESTORA Payment Receipt
                </p>
                <h3 className="text-lg font-bold text-text-primary mt-0.5">
                  {selectedReceipt.receiptNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="p-1 rounded text-text-secondary hover:text-text-primary"
              >
                <FiX className="size-5" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-text-secondary">Status</span>
                <span className="font-semibold uppercase text-text-primary">
                  {selectedReceipt.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Workspace</span>
                <span className="font-semibold text-text-primary">
                  {selectedReceipt.workspace?.name || "N/A"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Booking Reference</span>
                <span className="font-mono font-semibold text-text-primary">
                  #{selectedReceipt.booking?.bookingReference || "N/A"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Customer</span>
                <span className="font-semibold text-text-primary">
                  {selectedReceipt.customer?.fullName} ({selectedReceipt.customer?.email})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Razorpay Order ID</span>
                <span className="font-mono text-text-primary">
                  {selectedReceipt.razorpayOrderId}
                </span>
              </div>
              {selectedReceipt.razorpayPaymentId && (
                <div className="flex justify-between">
                  <span className="text-text-secondary">Razorpay Payment ID</span>
                  <span className="font-mono text-text-primary">
                    {selectedReceipt.razorpayPaymentId}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-text-secondary">Payment Method</span>
                <span className="capitalize font-semibold text-text-primary">
                  {selectedReceipt.method || "Online"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-secondary">Transaction Date</span>
                <span className="text-text-primary">
                  {formatDateTime(
                    selectedReceipt.paidAt || selectedReceipt.createdAt
                  )}
                </span>
              </div>
              <div className="flex justify-between pt-3 border-t border-border text-sm font-bold">
                <span className="text-text-primary">Total Amount</span>
                <span className="text-primary">
                  {formatCurrency(
                    selectedReceipt.amount,
                    selectedReceipt.currency
                  )}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-border print:hidden">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-xs font-semibold text-text-primary hover:bg-slate-50 transition"
              >
                <FiPrinter className="size-3.5" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setSelectedReceipt(null)}
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white hover:bg-primary-hover transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
