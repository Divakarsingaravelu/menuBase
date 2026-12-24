export type PlatformKey = 'swiggy' | 'zomato' | 'uber_eats' | 'doordash';
export type SyncStatus = 'synced' | 'pending' | 'failed';
export type EnhancerTone = 'crisp' | 'appetizing' | 'chef_special';
export type TargetLanguage = 'en' | 'hi' | 'mr' | 'ta' | 'kn';

export interface MenuModifier {
  name: string;
  priceDelta: number;
}

export type ChannelPricesMap = Partial<Record<PlatformKey, number>>;

export interface QuotaUsage {
  planTier: 'starter' | 'growth' | 'enterprise';
  planName: string;
  brands: { used: number; limit: number | null };
  items: { used: number; limit: number | null };
}
export type BillingCycle = 'monthly' | 'annual';
export type BillingMode = 'razorpay' | 'test';
export type SubscriptionStatus = 'active' | 'pending' | 'cancelled' | 'past_due';
export type PaymentStatus = 'created' | 'paid' | 'failed' | 'refunded';

export interface PlanDefinition {
  id: 'starter' | 'growth' | 'enterprise';
  name: string;
  subtitle: string;
  monthlyPriceInr: number | null;
  annualMonthlyPriceInr: number | null;
  monthlyAmountPaise: number | null;
  annualTotalAmountPaise: number | null;
  brandLimit: number | null;
  itemLimit: number | null;
  features: string[];
}

export interface Subscription {
  id: string;
  userId: string;
  planTier: 'starter' | 'growth' | 'enterprise';
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  provider: BillingMode;
  razorpaySubscriptionId: string | null;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  amountPaise: number;
  currency: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  subscriptionId: string | null;
  provider: BillingMode;
  planTier: 'starter' | 'growth' | 'enterprise';
  billingCycle: BillingCycle;
  amountPaise: number;
  currency: string;
  status: PaymentStatus;
  razorpayOrderId: string | null;
  razorpaySubscriptionId: string | null;
  razorpayPaymentId: string | null;
  method: string | null;
  invoiceNumber: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnterpriseInquiry {
  id: string;
  contactEmail: string;
  brandsCount: number;
  message: string;
  status: string;
  createdAt: string;
}

export interface BillingStatusResponse {
  mode: BillingMode;
  keyId: string | null;
  plans: PlanDefinition[];
  subscription: Subscription;
  payments: PaymentRecord[];
  enterpriseInquiries: EnterpriseInquiry[];
}

export interface CheckoutSession {
  mode: BillingMode;
  keyId: string | null;
  checkoutType: 'order' | 'subscription';
  paymentRecordId: string;
  invoiceNumber: string;
  planTier: 'growth';
  planName: string;
  billingCycle: BillingCycle;
  amountPaise: number;
  currency: string;
  orderId: string | null;
  subscriptionId: string | null;
  prefill: {
    name: string;
    email: string;
  };
}

export type DietaryTag = 'veg' | 'non_veg' | 'vegan' | 'egg' | 'unknown';
export type StockStatus = 'in_stock' | 'out_of_stock';

export interface ParsedMenuValidationIssue {
  field: 'item_name' | 'price' | 'category' | 'file';
  message: string;
}

export interface ParsedMenuItem {
  row_index: number;
  item_name: string;
  price: number | null;
  category: string;
  dietary_tag: DietaryTag;
  stock_status: StockStatus;
  raw_text: string;
  confidence: number | null;
  source: 'table' | 'line' | 'text';
  valid: boolean;
  issues: ParsedMenuValidationIssue[];
}

export interface SyncReadyMenuItem {
  item_name: string;
  price: number;
  category: string;
  dietary_tag: DietaryTag;
  stock_status: StockStatus;
}

export interface MenuCardAnalyzeResponse {
  mode: 'azure' | 'local_fallback';
  auth_mode: 'api_key' | 'default_azure_credential' | 'managed_identity' | 'none';
  model_id: string;
  api_version: string;
  request_id: string | null;
  warnings: string[];
  items: ParsedMenuItem[];
  valid_items: ParsedMenuItem[];
  invalid_items: ParsedMenuItem[];
  summary: {
    total_extracted: number;
    valid_count: number;
    invalid_count: number;
    categories: string[];
  };
  sync_payload: SyncReadyMenuItem[];
}

export interface MenuImportStatusResponse {
  configured: boolean;
  mode: 'azure' | 'local_fallback';
  authMode: 'api_key' | 'default_azure_credential' | 'managed_identity' | 'none';
  tier: 'F0' | 'S0';
  modelId: string;
  apiVersion: string;
}

export interface PlatformState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export type PlatformsMap = Record<PlatformKey, PlatformState>;

export interface User {
  id: string;
  email: string;
  ownerName: string;
  kitchenName: string;
  currency: '₹' | '$' | '£' | '€';
  planTier: 'starter' | 'growth' | 'enterprise';
  role?: 'owner' | 'manager' | 'staff';
  autoSync: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Brand {
  id: string;
  userId: string;
  name: string;
  slug?: string;
  cuisine: string;
  prepTimeMins: number;
  isActive: boolean;
  colorAccent: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MenuItem {
  id: string;
  userId: string;
  brandId: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  imageUrl?: string | null;
  inStock: boolean;
  restockAt?: string | null;
  channelPrices?: ChannelPricesMap;
  modifiers?: MenuModifier[];
  platforms: PlatformsMap;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformSummary {
  platform: PlatformKey;
  label: string;
  synced: number;
  pending: number;
  failed: number;
  total: number;
  lastSyncedAt: string | null;
}

export interface SyncLogEntry {
  id: string;
  brandId: string | null;
  menuItemId: string | null;
  itemName: string;
  platform: PlatformKey;
  platformLabel: string;
  status: SyncStatus;
  triggerSource: string;
  latencyMs: number;
  message: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export const PLATFORM_ORDER: PlatformKey[] = ['swiggy', 'zomato', 'uber_eats', 'doordash'];

export const PLATFORM_META: Record<
  PlatformKey,
  { label: string; short: string; colorClass: string }
> = {
  swiggy: { label: 'Swiggy', short: 'SW', colorClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300' },
  zomato: { label: 'Zomato', short: 'ZM', colorClass: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
  uber_eats: { label: 'Uber Eats', short: 'UE', colorClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  doordash: { label: 'DoorDash', short: 'DD', colorClass: 'bg-red-500/15 text-red-700 dark:text-red-300' },
};

export const MENU_CATEGORIES = [
  'Bowls',
  'Burgers',
  'Mains',
  'Starters',
  'Sides',
  'Drinks',
  'Desserts',
];

export const EMOJI_CHOICES = [
  '🍛', '🍲', '🥘', '🍔', '🧀', '🌶️', '🍟', '🥢', '🫓', '🍄',
  '🥗', '🍜', '🍕', '🌮', '🌯', '🥪', '🍗', '🥤', '🥛', '☕',
  '🍮', '🍪', '🍰', '🍽️',
];
