// Paystack client. If PAYSTACK_SECRET_KEY is not set, runs in mock mode so the
// full payment flow can be exercised locally and in demos without a real key.
const SECRET = process.env.PAYSTACK_SECRET_KEY;
const BASE = 'https://api.paystack.co';

export const mockMode = !SECRET;

async function paystackFetch(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  });
  const data = await res.json();
  if (!res.ok || data.status === false) {
    throw new Error(`Paystack error: ${data.message || res.statusText}`);
  }
  return data.data;
}

// amount is in naira; Paystack expects kobo.
export async function initializeTransaction({ email, amount, reference }) {
  if (mockMode) {
    return {
      authorization_url: `http://localhost:${process.env.PORT || 4000}/api/payments/mock-checkout/${reference}`,
      access_code: `mock_${reference}`,
      reference,
    };
  }
  return paystackFetch('/transaction/initialize', {
    method: 'POST',
    body: JSON.stringify({ email, amount: Math.round(amount * 100), reference }),
  });
}

export async function verifyTransaction(reference) {
  if (mockMode) {
    return { status: 'success', reference };
  }
  return paystackFetch(`/transaction/verify/${encodeURIComponent(reference)}`);
}

// --- Bank verification & payouts (Transfers API) ---

export async function listBanks() {
  if (mockMode) {
    return [
      { name: 'Access Bank', code: '044' },
      { name: 'GTBank', code: '058' },
      { name: 'First Bank of Nigeria', code: '011' },
      { name: 'United Bank for Africa', code: '033' },
      { name: 'Zenith Bank', code: '057' },
      { name: 'Opay', code: '999992' },
      { name: 'PalmPay', code: '999991' },
    ];
  }
  return paystackFetch('/bank?currency=NGN');
}

// Free account-name resolution — RepairHub's lightweight KYC check that the
// payout account matches the technician's registered name.
export async function resolveAccount(account_number, bank_code, fallbackName = 'Account Holder') {
  if (mockMode) {
    return { account_number, account_name: fallbackName };
  }
  return paystackFetch(`/bank/resolve?account_number=${encodeURIComponent(account_number)}&bank_code=${encodeURIComponent(bank_code)}`);
}

export async function createTransferRecipient({ name, account_number, bank_code }) {
  if (mockMode) {
    return { recipient_code: `RCP_mock_${account_number}` };
  }
  return paystackFetch('/transferrecipient', {
    method: 'POST',
    body: JSON.stringify({ type: 'nuban', name, account_number, bank_code, currency: 'NGN' }),
  });
}

export async function initiateTransfer({ amount, recipient_code, reason }) {
  if (mockMode) {
    return {
      status: 'success',
      transfer_code: `TRF_mock_${Date.now()}`,
      reference: `TRFREF-${Date.now()}`,
    };
  }
  return paystackFetch('/transfer', {
    method: 'POST',
    body: JSON.stringify({
      source: 'balance',
      amount: Math.round(amount * 100),
      recipient: recipient_code,
      reason,
    }),
  });
}
