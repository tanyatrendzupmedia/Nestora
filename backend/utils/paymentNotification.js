/**
 * Payment Confirmation & Receipt Notification Hook
 *
 * Currently NESTORA does not have an external email provider (e.g. Nodemailer/Resend)
 * configured in backend dependencies. This utility centralizes payment confirmation
 * notifications and receipt logging so an email/SMS transport can be plugged in
 * without modifying payment controllers.
 */
export const notifyPaymentConfirmed = async ({ booking, payment, customer }) => {
  try {
    const receiptSummary = {
      event: "PAYMENT_CONFIRMED",
      bookingReference: booking?.bookingReference,
      receiptNumber: payment?.receipt,
      razorpayOrderId: payment?.razorpayOrderId,
      razorpayPaymentId: payment?.razorpayPaymentId,
      amount: payment?.amount,
      currency: payment?.currency || "INR",
      method: payment?.method || "online",
      customerEmail: customer?.email || null,
      paidAt: payment?.paidAt || new Date(),
    };

    console.info("[NESTORA Payment Notification]", JSON.stringify(receiptSummary));
    return { delivered: false, reason: "No email transport configured", receiptSummary };
  } catch (err) {
    console.error("Payment notification hook error:", err.message);
    return { delivered: false, reason: err.message };
  }
};
