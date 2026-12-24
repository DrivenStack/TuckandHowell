/**
 * Links that open a record in ServiceTitan (the user must be signed in to ServiceTitan).
 * ServiceTitan does not document these page addresses; if one stops opening the right page,
 * change it here. Calls have no page of their own: their Call ID is shown to search for instead.
 */
const ST = "https://go.servicetitan.com";

export const stJobUrl = (jobId: number) => `${ST}/#/Job/Index/${jobId}`;
export const stCustomerUrl = (customerId: number) => `${ST}/#/Customer/${customerId}`;
export const stInvoiceUrl = (invoiceId: number) => `${ST}/#/Invoice/${invoiceId}`;
