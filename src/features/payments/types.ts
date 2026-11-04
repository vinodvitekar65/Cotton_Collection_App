export type PaymentMethod = 'cash' | 'upi' | 'other';

export type PaymentWorkerBalance = {
  id: string;
  full_name: string;
  mobile_number: string | null;
  total_earnings_paise: number;
  total_paid_paise: number;
  pending_paise: number;
};

export type PaymentOverview = {
  totalEarningsPaise: number;
  totalPaidPaise: number;
  totalPendingPaise: number;
  fullyPaidLabourers: number;
  partiallyPaidLabourers: number;
  unpaidLabourers: number;
};

export type PaymentRecord = {
  id: string;
  labourer_id: string;
  labourer_name: string;
  payment_date: string;
  amount_paise: number;
  method: PaymentMethod;
  transaction_reference: string | null;
  notes: string | null;
  reverses_payment_id: string | null;
  has_reversal: number;
};

export type RecordPaymentInput = {
  farmId: string;
  labourerId: string;
  paymentDate: string;
  amountPaise: number;
  method: PaymentMethod;
  transactionReference?: string;
  notes?: string;
};

export type PaymentReceiptData = {
  id: string;
  farm_name: string;
  labourer_name: string;
  payment_date: string;
  amount_paise: number;
  method: PaymentMethod;
  transaction_reference: string | null;
  notes: string | null;
  reverses_payment_id: string | null;
  has_reversal?: number;
  allocations: { collection_date: string; weight_grams: number; rate_per_kg_paise: number; amount_paise: number }[];
};
