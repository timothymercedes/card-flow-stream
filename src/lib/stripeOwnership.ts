/** Provider identity is authoritative; a caller-writable database ID is not proof. */
export function assertConnectOwner(account: { id: string; deleted?: unknown; metadata?: Record<string, string> | null }, expectedId: string, sellerId: string) {
  if (!sellerId || account.deleted || account.id !== expectedId || account.metadata?.['seller_id'] !== sellerId) {
    throw new Error("Seller account ownership could not be verified.");
  }
}

export async function verifyConnectOwner(provider: { accounts: { retrieve: (id: string) => Promise<{ id: string; deleted?: unknown; metadata?: Record<string, string> | null }> } }, accountId: string, sellerId: string) {
  const account = await provider.accounts.retrieve(accountId);
  assertConnectOwner(account, accountId, sellerId);
  return account;
}

export function ownedCustomers<T extends { metadata?: Record<string, string> | null }>(customers: T[], userId: string) {
  return customers.filter((customer) => !!userId && customer.metadata?.['userId'] === userId);
}

export function assertBuyerCustomer(customer: { deleted?: unknown; metadata?: Record<string, string> | null }, userId: string) {
  if (!userId || customer.deleted || customer.metadata?.['user_id'] !== userId) throw new Error("Payment method ownership could not be verified.");
}

export async function verifyBuyerPayment(provider: {
  customers: { retrieve: (id: string) => Promise<{ deleted?: unknown; metadata?: Record<string, string> | null }> };
  paymentMethods: { retrieve: (id: string) => Promise<{ id: string; customer: string | { id: string } | null }> };
}, customerId: string, paymentMethodId: string, userId: string) {
  const customer = await provider.customers.retrieve(customerId);
  assertBuyerCustomer(customer, userId);
  const method = await provider.paymentMethods.retrieve(paymentMethodId);
  const attached = typeof method.customer === "string" ? method.customer : method.customer?.id;
  if (method.id !== paymentMethodId || attached !== customerId) throw new Error("Payment method ownership could not be verified.");
}