import crypto from "crypto";
import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Payment from "../models/Payment.js";
import Workspace from "../models/Workspace.js";
import { notifyPaymentConfirmed } from "../utils/paymentNotification.js";

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

const getRazorpayCredentials = () => {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    const error = new Error(
      "Razorpay payment gateway is not configured on the server."
    );
    error.status = 503;
    throw error;
  }

  return { keyId, keySecret };
};

const razorpayRequest = async (endpoint, options = {}) => {
  const { keyId, keySecret } = getRazorpayCredentials();
  const authHeader = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  const response = await fetch(`${RAZORPAY_API_BASE}${endpoint}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Basic ${authHeader}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errMsg =
      data?.error?.description ||
      data?.error?.reason ||
      "Razorpay gateway request failed.";
    const error = new Error(errMsg);
    error.status = response.status >= 500 ? 502 : 400;
    throw error;
  }

  return data;
};

const safeTimingEqual = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const extractMethodDetails = (rzpPayment) => {
  if (!rzpPayment) return {};
  return {
    bank: rzpPayment.bank || null,
    wallet: rzpPayment.wallet || null,
    vpa: rzpPayment.vpa || null,
    cardLast4: rzpPayment.card?.last4 || null,
    cardNetwork: rzpPayment.card?.network || null,
  };
};

const finalizeSuccessfulPayment = async ({
  booking,
  payment,
  razorpayPaymentId,
  razorpaySignature = null,
  rzpPaymentDetails = null,
  verifiedBy = "checkout",
}) => {
  const now = new Date();
  const method = rzpPaymentDetails?.method || payment.method || "online";
  const methodDetails = rzpPaymentDetails
    ? extractMethodDetails(rzpPaymentDetails)
    : payment.methodDetails;

  payment.razorpayPaymentId = razorpayPaymentId;
  if (razorpaySignature) {
    payment.razorpaySignature = razorpaySignature;
  }
  payment.status = "paid";
  payment.method = method;
  payment.methodDetails = methodDetails;
  payment.paidAt = payment.paidAt || now;
  payment.verifiedBy = verifiedBy;
  payment.failureCode = null;
  payment.failureDescription = null;
  payment.failureReason = null;
  await payment.save();

  booking.paymentStatus = "paid";
  booking.paymentMethod = "online";
  booking.razorpayOrderId = payment.razorpayOrderId;
  booking.razorpayPaymentId = razorpayPaymentId;
  booking.paidAt = payment.paidAt;
  booking.latestPaymentId = payment._id;
  if (booking.status === "pending") {
    booking.status = "confirmed";
  }
  await booking.save();

  return { booking, payment };
};

// ----------------------------------
// CREATE RAZORPAY ORDER
// ----------------------------------
export const createRazorpayOrder = async (req, res) => {
  try {
    const { bookingId } = req.body;

    if (!bookingId || !mongoose.isValidObjectId(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Valid booking ID is required.",
      });
    }

    const booking = await Booking.findById(bookingId).populate({
      path: "workspace",
      select: "name slug address type",
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Ownership validation
    if (booking.customer.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to pay for this booking.",
      });
    }

    if (["cancelled", "rejected"].includes(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot initiate payment for a ${booking.status} booking.`,
      });
    }

    // Prevent duplicate payment
    const existingPaidPayment = await Payment.findOne({
      booking: booking._id,
      status: "paid",
    });

    if (booking.paymentStatus === "paid" || existingPaidPayment) {
      return res.status(409).json({
        success: false,
        message: "This booking has already been paid.",
      });
    }

    // Server-side amount calculation from persisted booking record
    const serverAmount = Number(booking.pricing?.totalAmount);
    if (!Number.isFinite(serverAmount) || serverAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking amount for online payment.",
      });
    }

    const amountInPaise = Math.round(serverAmount * 100);
    const currency = (booking.pricing?.currency || "INR").toUpperCase();
    const { keyId } = getRazorpayCredentials();

    // Idempotency: reuse an open order for this booking & exact amount if available
    const existingOpenPayment = await Payment.findOne({
      booking: booking._id,
      status: { $in: ["created", "pending", "dismissed"] },
      amountInPaise,
      currency,
    }).sort({ createdAt: -1 });

    if (existingOpenPayment) {
      if (existingOpenPayment.status === "dismissed") {
        existingOpenPayment.status = "created";
        existingOpenPayment.attempts += 1;
        await existingOpenPayment.save();
      }

      return res.status(200).json({
        success: true,
        reused: true,
        order: {
          orderId: existingOpenPayment.razorpayOrderId,
          amount: existingOpenPayment.amountInPaise,
          amountInRupees: existingOpenPayment.amount,
          currency: existingOpenPayment.currency,
          receipt: existingOpenPayment.receipt,
          keyId,
          bookingId: booking._id,
          bookingReference: booking.bookingReference,
          workspaceName: booking.workspace?.name || "NESTORA Workspace",
          prefill: {
            name: req.user.fullName || "",
            email: req.user.email || "",
            contact: req.user.phone || "",
          },
        },
      });
    }

    // Create new order via Razorpay REST API
    const receipt = `${booking.bookingReference}-${Date.now().toString().slice(-6)}`.slice(0, 40);
    const rzpOrder = await razorpayRequest("/orders", {
      method: "POST",
      body: {
        amount: amountInPaise,
        currency,
        receipt,
        notes: {
          bookingId: booking._id.toString(),
          bookingReference: booking.bookingReference,
          customerId: req.user._id.toString(),
          workspaceId: booking.workspace?._id?.toString() || "",
        },
      },
    });

    const payment = await Payment.create({
      receipt: booking.bookingReference,
      booking: booking._id,
      customer: req.user._id,
      workspace: booking.workspace?._id || booking.workspace,
      razorpayOrderId: rzpOrder.id,
      amount: serverAmount,
      amountInPaise: rzpOrder.amount,
      currency: rzpOrder.currency || currency,
      status: "created",
    });

    booking.paymentStatus = "pending";
    booking.paymentMethod = "online";
    booking.razorpayOrderId = rzpOrder.id;
    booking.latestPaymentId = payment._id;
    await booking.save();

    return res.status(201).json({
      success: true,
      order: {
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        amountInRupees: serverAmount,
        currency: rzpOrder.currency || currency,
        receipt: payment.receipt,
        keyId,
        bookingId: booking._id,
        bookingReference: booking.bookingReference,
        workspaceName: booking.workspace?.name || "NESTORA Workspace",
        prefill: {
          name: req.user.fullName || "",
          email: req.user.email || "",
          contact: req.user.phone || "",
        },
      },
    });
  } catch (error) {
    console.error("Create Razorpay order error:", error);
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to initiate Razorpay payment.",
    });
  }
};

// ----------------------------------
// VERIFY RAZORPAY PAYMENT SIGNATURE
// ----------------------------------
export const verifyRazorpayPayment = async (req, res) => {
  try {
    const {
      bookingId,
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
    } = req.body;

    if (
      !bookingId ||
      !mongoose.isValidObjectId(bookingId) ||
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({
        success: false,
        message: "Missing required payment verification fields.",
      });
    }

    const booking = await Booking.findById(bookingId).populate({
      path: "workspace",
      select: "name slug type address images pricing",
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.customer.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to verify payment for this booking.",
      });
    }

    const payment = await Payment.findOne({
      booking: booking._id,
      razorpayOrderId: razorpay_order_id,
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment order record not found.",
      });
    }

    // Idempotency: already verified and paid
    if (
      payment.status === "paid" &&
      payment.razorpayPaymentId === razorpay_payment_id
    ) {
      return res.status(200).json({
        success: true,
        alreadyVerified: true,
        message: "Payment already verified.",
        booking,
        payment,
      });
    }

    const { keySecret } = getRazorpayCredentials();

    const expectedSignature = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const isValidSignature = safeTimingEqual(
      expectedSignature,
      razorpay_signature
    );

    if (!isValidSignature) {
      payment.status = "failed";
      payment.failureReason = "Invalid Razorpay signature";
      await payment.save();

      if (booking.paymentStatus !== "paid") {
        booking.paymentStatus = "failed";
        await booking.save();
      }

      return res.status(400).json({
        success: false,
        message: "Payment signature verification failed.",
      });
    }

    // Fetch payment details from Razorpay to record exact payment method (UPI/card/netbanking/wallet)
    let rzpPaymentDetails = null;
    try {
      rzpPaymentDetails = await razorpayRequest(
        `/payments/${razorpay_payment_id}`
      );

      // Ensure payment belongs to the expected order and amount matches
      if (
        rzpPaymentDetails.order_id &&
        rzpPaymentDetails.order_id !== razorpay_order_id
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment order mismatch detected.",
        });
      }
      if (
        typeof rzpPaymentDetails.amount === "number" &&
        rzpPaymentDetails.amount !== payment.amountInPaise
      ) {
        return res.status(400).json({
          success: false,
          message: "Payment amount mismatch detected.",
        });
      }
    } catch (fetchErr) {
      console.warn(
        "Unable to fetch Razorpay payment details (signature already verified):",
        fetchErr.message
      );
    }

    await finalizeSuccessfulPayment({
      booking,
      payment,
      razorpayPaymentId: razorpay_payment_id,
      razorpaySignature: razorpay_signature,
      rzpPaymentDetails,
      verifiedBy: "checkout",
    });

    await notifyPaymentConfirmed({
      booking,
      payment,
      customer: req.user,
    });

    return res.status(200).json({
      success: true,
      message: "Payment verified and booking confirmed.",
      booking,
      payment,
    });
  } catch (error) {
    console.error("Verify Razorpay payment error:", error);
    return res.status(error.status || 500).json({
      success: false,
      message: error.message || "Unable to verify payment.",
    });
  }
};

// ----------------------------------
// RECORD FAILED OR DISMISSED PAYMENT
// ----------------------------------
export const recordPaymentFailure = async (req, res) => {
  try {
    const {
      bookingId,
      razorpay_order_id,
      razorpay_payment_id,
      status = "failed",
      code,
      description,
      reason,
    } = req.body;

    if (!bookingId || !mongoose.isValidObjectId(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Valid booking ID is required.",
      });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.customer.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to update this payment.",
      });
    }

    if (booking.paymentStatus === "paid") {
      return res.status(200).json({
        success: true,
        message: "Booking is already paid.",
        booking,
      });
    }

    const targetStatus = status === "dismissed" ? "dismissed" : "failed";

    const paymentFilter = razorpay_order_id
      ? { booking: booking._id, razorpayOrderId: razorpay_order_id }
      : { booking: booking._id };

    const payment = await Payment.findOne(paymentFilter).sort({ createdAt: -1 });

    if (payment && payment.status !== "paid") {
      payment.status = targetStatus;
      if (razorpay_payment_id) {
        payment.razorpayPaymentId = razorpay_payment_id;
      }
      payment.failureCode = code || null;
      payment.failureDescription = description || null;
      payment.failureReason =
        reason ||
        (targetStatus === "dismissed"
          ? "Payment modal dismissed by user"
          : "Payment failed");
      await payment.save();
    }

    booking.paymentStatus = targetStatus === "failed" ? "failed" : "unpaid";
    await booking.save();

    return res.status(200).json({
      success: true,
      message:
        targetStatus === "dismissed"
          ? "Payment was cancelled. You can retry anytime from My Bookings."
          : "Payment failure recorded. You can retry payment.",
      booking,
      payment,
    });
  } catch (error) {
    console.error("Record payment failure error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to record payment status.",
    });
  }
};

// ----------------------------------
// CUSTOMER PAYMENT HISTORY
// ----------------------------------
export const getMyPayments = async (req, res) => {
  try {
    const payments = await Payment.find({ customer: req.user._id })
      .populate({
        path: "booking",
        select:
          "bookingReference bookingDate bookingType startTime endTime duration guests status paymentStatus pricing coupon",
      })
      .populate({
        path: "workspace",
        select: "name slug type address images",
      })
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      payments,
    });
  } catch (error) {
    console.error("Get my payments error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch payment history.",
    });
  }
};

// ----------------------------------
// PAYMENT RECEIPT ACCESS (ROLE-BASED)
// ----------------------------------
export const getPaymentReceipt = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    const payment = await Payment.findById(id)
      .populate({
        path: "booking",
        select:
          "bookingReference bookingDate bookingType startTime endTime duration guests status paymentStatus pricing coupon",
      })
      .populate({
        path: "workspace",
        select: "name slug type address owner",
      })
      .populate({
        path: "customer",
        select: "fullName email phone",
      });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment receipt not found.",
      });
    }

    // Role-based access check: customer who paid, workspace owner, or admin
    const isCustomerOwner =
      payment.customer?._id?.toString() === req.user._id.toString();
    const isAdmin = req.user.role === "admin";
    let isWorkspaceOwner = false;

    if (req.user.role === "owner" && payment.workspace?._id) {
      const ownedWorkspace = await Workspace.findOne({
        _id: payment.workspace._id,
        owner: req.user._id,
      }).select("_id");
      isWorkspaceOwner = Boolean(ownedWorkspace);
    }

    if (!isCustomerOwner && !isAdmin && !isWorkspaceOwner) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this receipt.",
      });
    }

    return res.status(200).json({
      success: true,
      receipt: {
        receiptNumber: `RCPT-${payment.receipt}`,
        paymentId: payment._id,
        razorpayOrderId: payment.razorpayOrderId,
        razorpayPaymentId: payment.razorpayPaymentId,
        status: payment.status,
        method: payment.method,
        methodDetails: payment.methodDetails,
        amount: payment.amount,
        currency: payment.currency,
        paidAt: payment.paidAt,
        createdAt: payment.createdAt,
        booking: payment.booking,
        workspace: payment.workspace,
        customer: payment.customer,
      },
    });
  } catch (error) {
    console.error("Get payment receipt error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch payment receipt.",
    });
  }
};
