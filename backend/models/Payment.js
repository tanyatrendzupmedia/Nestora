import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    receipt: {
      type: String,
      required: true,
      trim: true,
    },

    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },

    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    workspace: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Workspace",
      required: true,
    },

    provider: {
      type: String,
      enum: ["razorpay"],
      default: "razorpay",
    },

    razorpayOrderId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    razorpayPaymentId: {
      type: String,
      default: null,
      trim: true,
    },

    razorpaySignature: {
      type: String,
      default: null,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    amountInPaise: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "INR",
      uppercase: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["created", "pending", "paid", "failed", "dismissed", "refunded"],
      default: "created",
    },

    method: {
      type: String,
      default: null,
      trim: true,
    },

    methodDetails: {
      bank: { type: String, default: null },
      wallet: { type: String, default: null },
      vpa: { type: String, default: null },
      cardLast4: { type: String, default: null },
      cardNetwork: { type: String, default: null },
    },

    attempts: {
      type: Number,
      default: 1,
      min: 1,
    },

    failureCode: {
      type: String,
      default: null,
    },

    failureDescription: {
      type: String,
      default: null,
    },

    failureReason: {
      type: String,
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    verifiedBy: {
      type: String,
      enum: ["checkout", "webhook", null],
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

paymentSchema.index({ customer: 1, createdAt: -1 });
paymentSchema.index({ booking: 1, createdAt: -1 });
paymentSchema.index({ razorpayPaymentId: 1 }, { sparse: true });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;
