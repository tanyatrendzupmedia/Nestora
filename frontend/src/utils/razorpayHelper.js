const API_BASE_URL =
  import.meta.env.VITE_API_URL || "http://localhost:5000";

const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

let razorpayScriptPromise = null;

export const loadRazorpayScript = () => {
  if (typeof window !== "undefined" && window.Razorpay) {
    return Promise.resolve(true);
  }

  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      razorpayScriptPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayScriptPromise;
};

export const initiateRazorpayPayment = async ({
  bookingId,
  onSuccess,
  onFailure,
  onDismiss,
}) => {
  const scriptLoaded = await loadRazorpayScript();
  if (!scriptLoaded || !window.Razorpay) {
    throw new Error(
      "Unable to load Razorpay Checkout. Please check your internet connection and try again."
    );
  }

  const orderRes = await fetch(`${API_BASE_URL}/api/payments/create-order`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ bookingId }),
  });

  const orderData = await orderRes.json();
  if (!orderRes.ok || !orderData.success) {
    throw new Error(orderData.message || "Unable to initialize payment order.");
  }

  const { order } = orderData;
  const keyId = order.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID;

  if (!keyId) {
    throw new Error("Razorpay Key ID is not configured.");
  }

  let handledTerminalEvent = false;

  const options = {
    key: keyId,
    amount: order.amount,
    currency: order.currency || "INR",
    name: "NESTORA",
    description: `${order.workspaceName} (${order.bookingReference})`,
    order_id: order.orderId,
    prefill: order.prefill || {},
    notes: {
      bookingId: order.bookingId,
      bookingReference: order.bookingReference,
    },
    theme: {
      color: "#2563eb",
    },
    handler: async (response) => {
      handledTerminalEvent = true;
      try {
        const verifyRes = await fetch(`${API_BASE_URL}/api/payments/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            bookingId,
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
          }),
        });

        const verifyData = await verifyRes.json();
        if (!verifyRes.ok || !verifyData.success) {
          throw new Error(
            verifyData.message || "Payment signature verification failed."
          );
        }

        if (onSuccess) onSuccess(verifyData);
      } catch (err) {
        if (onFailure) {
          onFailure(err.message || "Payment verification failed.");
        }
      }
    },
    modal: {
      ondismiss: async () => {
        if (handledTerminalEvent) return;
        try {
          await fetch(`${API_BASE_URL}/api/payments/failure`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              bookingId,
              razorpay_order_id: order.orderId,
              status: "dismissed",
            }),
          });
        } catch {
          // Best-effort status sync
        }
        if (onDismiss) {
          onDismiss(
            "Payment window closed. Your booking is saved as pending — you can retry payment anytime."
          );
        }
      },
    },
  };

  const rzp = new window.Razorpay(options);

  rzp.on("payment.failed", async (response) => {
    handledTerminalEvent = true;
    const errInfo = response?.error || {};
    try {
      await fetch(`${API_BASE_URL}/api/payments/failure`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          bookingId,
          razorpay_order_id: errInfo.metadata?.order_id || order.orderId,
          razorpay_payment_id: errInfo.metadata?.payment_id || null,
          status: "failed",
          code: errInfo.code || null,
          description: errInfo.description || null,
          reason: errInfo.reason || null,
        }),
      });
    } catch {
      // Best-effort status sync
    }

    if (onFailure) {
      onFailure(
        errInfo.description ||
          "Payment failed. Please try again with another payment method."
      );
    }
  });

  rzp.open();
};
