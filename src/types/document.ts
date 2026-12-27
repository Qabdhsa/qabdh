export type Locale = "ar" | "en";

export type DocumentType = "quotation" | "receipt" | "invoice";

export type CurrencyCode = "SAR" | "AED" | "KWD" | "QAR" | "BHD" | "OMR" | "USD";

export type TemplateType = "emerald" | "classic" | "executive";

export type PlanTier = "free" | "pro";

export interface PartyDetails {
  name: string;
  company: string;
  phone: string;
  email: string;
  city: string;
  iban: string;
  bank: string;
  payment: string;
  logo: string;
}

export interface LineItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface DocumentData {
  type: DocumentType;
  number: string;
  issueDate: string;
  dueDate: string;
  currency: CurrencyCode;
  sender: PartyDetails;
  client: PartyDetails;
  items: LineItem[];
  discountType: "fixed" | "percent";
  discount: number;
  vatEnabled: boolean;
  vatRate: number;
  notes: string;
  terms: string;
  template: TemplateType;
  accent: string;
  paymentAmount?: number;
  amountPaid?: number;
  amountDue?: number;
  sourceDocumentNumber?: string;
}

export interface AIParsedDocument {
  clientName?: string;
  clientCompany?: string;
  clientPhone?: string;
  documentType?: DocumentType;
  currency?: CurrencyCode;
  items?: Array<{
    description?: string;
    quantity?: number;
    unitPrice?: number;
  }>;
  discount?: number;
  discountType?: "fixed" | "percent";
  vatEnabled?: boolean;
  notes?: string;
  terms?: string;
}

