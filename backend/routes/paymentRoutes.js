import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  createRazorpayOrder,
  verifyRazorpayPayment,
  recordPaymentFailure,
  getMyPayments,
  getPaymentReceipt,
} from "../controllers/paymentController.js";

const router = express.Router();

// Authenticated payment routes
router.use(protect);

router.post("/create-order", createRazorpayOrder);
router.post("/verify", verifyRazorpayPayment);
router.post("/failure", recordPaymentFailure);
router.get("/my-payments", getMyPayments);
router.get("/:id/receipt", getPaymentReceipt);

export default router;
